# Configuration Guide - AI Receptionist for Chiropractic Offices

Everything this build reads, where it lives and how to verify it. Values marked
**secret** belong in Worker secrets or `.dev.vars` (never in D1, never in git).

## 1. Bindings (`wrangler.jsonc`)

| Binding | Type | Purpose |
| --- | --- | --- |
| `RECEPTIONIST` | Durable Object (`ReceptionistAgent`) | text/chat/email agent state |
| `PHONE_RECEPTIONIST` | Durable Object (`PhoneReceptionistAgent`) | voice agent state |
| `DB` | D1 database | events, leads, bookings, summaries, opt-outs, tenants |
| `AI` | Workers AI | speech-to-text / text-to-speech / model fallback |
| `ASSETS` | static assets (`public/`) | demo UI |
| `SIDE_EFFECTS` | Queue producer | SMS, email, CRM, calendar, escalation jobs |
| `SIDE_EFFECTS_DLQ` | Queue (dead letter) | terminal failures |
| `EMAIL` | `send_email` (optional) | Cloudflare Email Routing outbound |

Create the D1 database and queues once, then fill their ids in
`wrangler.jsonc`:

```bash
npx wrangler d1 create ai-receptionist-chiropractor
npx wrangler queues create ai-receptionist-chiropractor-side-effects
npx wrangler queues create ai-receptionist-chiropractor-side-effects-dlq
```

## 2. Database

```bash
# New database
npx wrangler d1 execute ai-receptionist-chiropractor --remote --file=schema.sql
# Existing database (additive)
npx wrangler d1 migrations apply DB --remote
```

| Migration | Contents |
| --- | --- |
| `0001_initial.sql` | base tables |
| `0002_v1_1.sql` | tenant attribution, webhook idempotency |
| `0003_v1_2.sql` | email opt-outs, tenant email addresses |

### Tenant onboarding

```sql
INSERT INTO tenants (id, slug, name, vertical_id, tier_id, state,
  business_name, business_hours, timezone, calendar_provider,
  calendar_api_key_ref, recording_consent_model)
VALUES ('t_1', 'my-practice', 'My Practice', 'chiropractic', 'pro', 'CA',
  'My Practice Name', 'Mon-Fri 08:00-17:00', 'America/Chicago', 'google',
  'MY_CALENDAR_KEY', 'all_party');

INSERT INTO tenant_phone_numbers (to_number, tenant_id, label)
VALUES ('+14155550100', 't_1', 'Main line');

-- optional: inbound email routing for the same tenant
INSERT INTO tenant_email_addresses (email, tenant_id, label)
VALUES ('frontdesk@mypractice.example', 't_1', 'Front desk email');
```

Inbound SMS/voice selects the tenant by destination number; inbound email
selects it by destination address.

## 3. Core variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `DEFAULT_VERTICAL` | `chiropractic` | vertical when no tenant matches |
| `DEFAULT_TIER` | `pro` | tier when no tenant matches |
| `DEFAULT_STATE` | (empty) | jurisdiction for compliance defaults |
| `DEFAULT_TO_NUMBER` | (empty) | fallback destination number |
| `ALLOWED_ORIGIN` | `*` | CORS origin for the widget |
| `MODEL_ID` | `@cf/meta/llama-3.1-8b-instruct` | phrasing model |
| `AI_GATEWAY_ID` | `default` | Workers AI gateway |
| `STT_MODEL` | `@cf/deepgram/flux` | speech-to-text |
| `TTS_MODEL` | `@cf/deepgram/aura-1` | text-to-speech (browser) |
| `USE_AI_PHRASE` | unset | `true` enables optional model phrasing |
| `AI_DISCLOSURE_POLICY` | `always` | `always`, `required_only`, `never` |
| `RECORDING_ENABLED` | `true` | announce/record calls |
| `RECORDING_CONSENT_MODEL` | by jurisdiction | `all_party` or `one_party` |
| `QUEUE_MAX_RETRIES` | `5` | attempts before the DLQ |

## 4. Authentication secrets

| Secret | Required | Notes |
| --- | --- | --- |
| `ADMIN_TOKEN` | yes for admin routes | long random value; admin routes fail closed without it |
| `VOICE_UPGRADE_TOKEN` | for non-Twilio voice | WebSocket upgrade token |
| `WEBHOOK_TOKEN` | for generic/email webhooks | `x-webhook-token` header |
| `ALLOW_UNAUTHENTICATED_ADMIN` | lab only | never in production |

## 5. SMS and voice telephony

| Secret | Purpose |
| --- | --- |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Twilio SMS, webhook signatures, server-side voice |
| `TELNYX_API_KEY`, `TELNYX_FROM_NUMBER`, `TELNYX_PUBLIC_KEY`, `TELNYX_CREDENTIAL_CONNECTION_ID` | Telnyx SMS, signed webhooks, WebRTC voice |
| `SMS_PROVIDER` | `twilio` or `telnyx` (auto-detected otherwise) |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | PCM TTS/STT for telephony |
| `ALLOW_WORKERS_AI_TELEPHONY` | lab override; Workers AI TTS is MP3 and unsuitable for telephony |

Webhook URLs to register with the carriers:

- Twilio SMS: `https://<worker>/webhooks/twilio/sms`
- Twilio voice: `wss://<worker>/twilio/voice?To=<your number>` (media streams)
- Telnyx SMS: `https://<worker>/webhooks/telnyx/sms`

## 6. Email channel (v1.2)

### Inbound

Two supported paths:

1. **Cloudflare Email Routing** (native): add a route in the dashboard to the
   Worker's `email()` handler for the practice domain.
2. **JSON webhook**: any provider that can POST JSON to
   `POST /webhooks/email/inbound` with header `x-webhook-token: <WEBHOOK_TOKEN>`
   and a body like:

```json
{ "from": "patient@example.com", "to": "frontdesk@practice.example",
  "subject": "Can I book a cleaning?", "text": "Hi, next week if possible.",
  "messageId": "<abc@example.com>" }
```

### Outbound

The provider is picked automatically, or set explicitly with
`EMAIL_PROVIDER` = `cloudflare` | `resend` | `sendgrid` | `mailgun` | `webhook`.

| Provider | Needs |
| --- | --- |
| Cloudflare | `EMAIL` send_email binding + `EMAIL_FROM` |
| Resend | `RESEND_API_KEY` + `EMAIL_FROM` |
| SendGrid | `SENDGRID_API_KEY` + `EMAIL_FROM` |
| Mailgun | `MAILGUN_API_KEY`, `MAILGUN_DOMAIN` + `EMAIL_FROM` |
| Webhook | `EMAIL_WEBHOOK_URL` (+ optional `EMAIL_WEBHOOK_TOKEN`) |

With no provider configured, sends are explicit dry-runs: no network call.
`EMAIL_REPLY_TO` sets an optional reply-to address.

> CAN-SPAM note: commercial email must include your physical postal address and
> a working unsubscribe. Unsubscribe replies are honored before any further
> automated email is sent. Set EMAIL_FOOTER to your legal sender line (business
> name plus postal address): it is appended to every outbound email.

## 7. CRM, calendar and escalation

| Variable | Purpose |
| --- | --- |
| `CRM_WEBHOOK_URL` | lead/call payload delivery |
| `CALENDAR_WEBHOOK_URL`, `CALENDAR_API_KEY` | booking holds (key may be referenced per tenant) |
| `ESCALATION_WEBHOOK_URL`, `ESCALATION_WEBHOOK_TOKEN` | signed urgent handoff |
| `EMAIL_WEBHOOK_URL` | legacy lead email webhook |

All webhook URLs must be public HTTPS; private and link-local targets are
rejected.

## 8. Plans

`starter`, `pro`, `custom`, each gating features such as live booking, missed-call
text-back, call summaries, routing and voice. `GET /api/tiers` prints the matrix.

## 9. Local demo and verification

```bash
npm install
npm run demo        # http://localhost:8787, credential-free
npm test            # base + specialty suites
npm run verify      # syntax + tests + wrangler dry-run + release
npm run scripts:doc # regenerate docs/SCRIPTS.md from the specialty pack
npm run build:release
```

`npm run demo` needs no credentials and never sends real SMS, email, CRM or
calendar calls.
