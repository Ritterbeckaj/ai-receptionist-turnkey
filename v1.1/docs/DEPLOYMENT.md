# Deployment guide — all five AI Receptionists

This guide covers the five standalone builds in this repository: `dentist`, `chiropractor`, `vet`, `massage` and `medical`. Each build is a self-contained Cloudflare Worker with the same runtime and a different `decide(message, ctx)` hook. Nothing here requires a subscription or a monthly platform fee beyond your own Cloudflare usage.

## Build matrix

| Build | Worker name | Focus | Decisive rule | Default vertical |
| --- | --- | --- | --- | --- |
| dentist | `ai-receptionist-dentist` | Emergency triage and new-patient booking | `dental_emergency` → on-call handoff + same-day hold | `dental` |
| chiropractor | `ai-receptionist-chiropractor` | Recurring rescheduling, recall, 24/7 intake | `chiro_reschedule` → self-service recurring lane | `chiropractic` |
| vet | `ai-receptionist-vet` | Overflow and triage routing | `vet_emergency` → on-call route + safety boundary | `veterinary` |
| massage | `ai-receptionist-massage` | After-hours and weekend bookings | `impulse_booking` / `after_hours_booking` → immediate hold | `massage` |
| medical | `ai-receptionist-medical` | Front-desk deflection, no-hold FAQs | `clinical_escalation` → emergency boundary; FAQ/request deflection | `medical` |

The compliance layer, tier gates, tenant resolution and provider-neutral job layer are identical across all five. Deploy only the builds you intend to use; they do not share state.

## Prerequisites

- Node.js 22 or newer and npm.
- Wrangler 4.169.0 (`npm ci` installs the pinned version from each build's lockfile).
- A Cloudflare account with Workers, D1, Durable Objects, Queues, Cron Triggers and Workers AI / AI Gateway enabled.
- Authentication: `npx wrangler login`, or export `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
- Optional provider credentials for live telephony and side effects. The local demo needs none of them.

## 1. Verify before deploying

From the repository root, run the checks for each build you plan to deploy:

```bash
for b in dentist chiropractor vet massage medical; do
  (cd "$b" && npm run verify)
done
```

`npm run verify` runs the syntax check, base suite (70-72 checks depending on the build), specialty suite (8 checks), Wrangler dry-run (14 entries: 7 bindings plus 7 environment variables) and a deterministic 54-file release build. If you run several builds in parallel, give each suite its own port with `SPECIALTY_TEST_PORT=<8810..8814>`.

## 2. Install and configure one build

```bash
cd dentist                       # or chiropractor | vet | massage | medical
npm ci
cp .dev.vars.example .dev.vars   # local dev only; never commit .dev.vars
```

Set the Cloudflare binding ids in `wrangler.jsonc`:

- `d1_databases[0].database_id` — replace `REPLACE_WITH_D1_DATABASE_ID` with your D1 database UUID.
- `queues` — the primary queue defaults to `ai-receptionist-side-effects` and the DLQ to `ai-receptionist-side-effects-dlq`; use distinct names per build if you deploy several into one account. The primary consumer uses `max_retries = 5` and routes exhausted messages to the DLQ.

The one-click script performs both steps for you:

```bash
npm run deploy:cloudflare
APP_NAME=ai-receptionist-vet DB_NAME=ai-receptionist-vet npm run deploy:cloudflare
```

It checks authentication, installs dependencies, creates the D1 database and both queues if missing, writes the resource names and database id into `wrangler.jsonc`, applies migrations remotely and deploys the Worker. Pass `DB_ID=<uuid>` to reuse an existing database. Pass `SET_SECRETS=1` to also enter secrets interactively, or `DB_ID=<uuid>` to reuse an existing database.

## 3. Secrets

Local dev reads `.dev.vars`. Deployed Workers read Wrangler secrets:

```bash
npm run secrets                  # interactive, all standard names
npx wrangler secret put TWILIO_AUTH_TOKEN
```

Standard names: `ADMIN_TOKEN` (required in v1.1; admin routes fail closed when it is absent), `WEBHOOK_TOKEN`, `ALLOWED_ORIGIN`, `MODEL_ID`, `AI_GATEWAY_ID`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `TELNYX_API_KEY`, `TELNYX_FROM_NUMBER`, `TELNYX_CREDENTIAL_CONNECTION_ID`, `TELNYX_PUBLIC_KEY`, `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, `CRM_WEBHOOK_URL`, `EMAIL_WEBHOOK_URL`, `CALENDAR_WEBHOOK_URL`, `CALENDAR_API_KEY`, `ESCALATION_WEBHOOK_URL`, `ESCALATION_WEBHOOK_TOKEN`, `DEFAULT_STATE`, `AI_DISCLOSURE_POLICY`, `RECORDING_CONSENT_MODEL`.

Notes:

- Telephony PCM audio for Twilio requires ElevenLabs TTS; Workers AI TTS returns MP3 and is incompatible with that path.
- Per-tenant calendar credentials use their own secret binding names from the D1 `calendar_api_key_ref` column, for example `npx wrangler secret put BRIGHT_CALENDAR_KEY`.
- `ALLOW_UNAUTHENTICATED_ADMIN` and `ALLOW_UNAUTHENTICATED_AGENT_ADMIN` are explicit lab-only escape hatches; never set them in production.
- `ALLOW_UNAUTHENTICATED_ADMIN` and `ALLOW_UNAUTHENTICATED_AGENT_ADMIN` are explicit lab-only escape hatches; never set them in production.
- `ALLOW_UNAUTHENTICATED_ADMIN` and `ALLOW_UNAUTHENTICATED_AGENT_ADMIN` are explicit lab-only escape hatches; never set them in production.
- `ALLOW_UNAUTHENTICATED_ADMIN` and `ALLOW_UNAUTHENTICATED_AGENT_ADMIN` are explicit lab-only escape hatches; never set them in production.
- `ALLOW_UNAUTHENTICATED_ADMIN` and `ALLOW_UNAUTHENTICATED_AGENT_ADMIN` are explicit lab-only escape hatches; never set them in production.
- Secrets are never written to D1, `wrangler.jsonc` or a release ZIP.

## 4. Database and tenants

```bash
npm run db:local                 # local D1 migrations
npx wrangler d1 migrations apply DB --remote
```

`migrations/0002_v1_1.sql` adds `events.tenant_id`, `events.to_number`, indexes and the `webhook_deliveries` idempotency table. Apply all migrations before upgrading an existing v1 database. `migrations/0002_v1_1.sql` adds `events.tenant_id`, `events.to_number`, indexes and the `webhook_deliveries` idempotency table. Apply all migrations before upgrading an existing v1 database. `migrations/0002_v1_1.sql` adds `events.tenant_id`, `events.to_number`, indexes and the `webhook_deliveries` idempotency table. Apply all migrations before upgrading an existing v1 database. `migrations/0002_v1_1.sql` adds `events.tenant_id`, `events.to_number`, indexes and the `webhook_deliveries` idempotency table. Apply all migrations before upgrading an existing v1 database. `migrations/0002_v1_1.sql` adds `events.tenant_id`, `events.to_number`, indexes and the `webhook_deliveries` idempotency table. Apply all migrations before upgrading an existing v1 database. Insert tenant rows using the examples in `schema.sql`. Tenant resolution is keyed on the inbound `To` number, so each phone number needs a row with its vertical, tier and compliance settings. `DEFAULT_VERTICAL` and `DEFAULT_TIER` in `wrangler.jsonc` are fallbacks only.

## 5. Deploy and smoke-test

```bash
npm run deploy                   # migrations --remote, then wrangler deploy
```

After deployment:

```bash
curl https://<your-worker>/api/health
curl https://<your-worker>/api/specialty
```

`/api/specialty` publishes the hook map, capacity, KPIs, rules and seeded scenarios for the chosen specialty. Point Twilio/Telnyx webhooks at `/twilio/voice` and `/webhooks/*`. Place a test call and confirm the AI disclosure is spoken before any booking action and that recording consent and SMS opt-out are honored.

## Alternative platforms

Each ZIP also contains ready-to-edit deployment assets:

- `deploy/github-actions.yml` — CI verification and deploy workflow.
- `deploy/terraform/main.tf` and `terraform.tfvars.example` — infrastructure as code.
- `Dockerfile` and `docker-compose.yml` — local container path.
- `fly.toml`, `netlify.toml` + `netlify/edge-functions/receptionist.mjs`, `render.yaml`, `vercel.json` — platform-specific manifests. These require adaptation to each provider's runtime; the Cloudflare Worker path is the verified one.

## Rollback and operations

```bash
npx wrangler deployments list
npx wrangler rollback                # previous deployment
npx wrangler tail                    # live logs; observability is enabled
```

Keep one D1 database plus a primary queue and DLQ per deployed specialty to avoid cross-tenant confusion. Re-run `npm run verify` after any change to `src/specialty.mjs` or `src/specialty-core.mjs`, then rebuild the release archive so the published hash reflects the change.

## Compliance and optional upgrade

The AI disclosure, recording-consent gate and persisted SMS opt-out are enforced in the base service before any specialty answer. The optional `Article 50 Disclosure Layer for AI Receptionists` kit adds the EU AI Act Article 50 transparency prompt, first-spoken-line guidance, evidence log and marking guidance for all five builds. It is a self-assessment aid, not legal advice or certification.

No credentials, real phone calls, SMS, email, CRM or calendar calls are used in the local demo. Deployment instructions above are for your own Cloudflare account and your own provider credentials.
