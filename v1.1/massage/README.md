# Massage After-Hours Booking Receptionist

A standalone specialty build derived from the canonical completed stack at `/root/Desktop/ai-receptionist`. It keeps the same multi-tenant Worker, D1 tenant resolution, compliance defaults, tier gates and provider-neutral job layer, but changes the hook logic so the receptionist is oriented to one niche: **After-hours and weekend impulse bookings**.

## Niche focus

Capture impulsive 8 PM+ and Sunday-morning bookings while no one is at the desk.

## What changed from the base

- `src/specialty-core.mjs` adds first-match rule execution, tier-gate preservation, compliance events, handoff payloads, capacity reporting and a time-window helper. It has no `cloudflare:` imports, so Node tests exercise the real logic.
- `src/specialty.mjs` defines this build's rules, scenarios, references and hook outputs.
- `src/service.mjs`, `src/worker-core.mjs`, `src/worker.mjs` and `src/agent.mjs` inject `decide()` into HTTP chat, Agent chat and voice turns; canonical CRM/email/calendar jobs are deduplicated.
- `GET /api/specialty` exposes hook names, capacity, KPIs, rules, scenarios and references without credentials.
- `tools/demo-server.mjs` and `public/` render a deterministic, credential-free live demo driven by this build's scenarios.

## v1.1 hardening

This build includes the shared v1.1 correctness and security release:

- Admin endpoints fail closed; Agent `/state` and `/configure` require the same token guard.
- SMS opt-outs persist in D1 and suppress missed-call and callback SMS jobs.
- Webhook deliveries are idempotent across isolates; Twilio `MessageSid` and Telnyx event IDs are deduplicated.
- `events` records retain `tenant_id` and `to_number`; event IDs are unique per record.
- Queue failures retry, `SIDE_EFFECTS_DLQ` is configured, and voice jobs use the expected `kind` field.
- Emergency answers enqueue a signed escalation webhook job.
- Signature comparisons are constant-time, outbound webhooks are HTTPS-only, and 500 bodies expose only a request ID.
- `migrations/0002_v1_1.sql` is the additive upgrade for existing databases.

The complete finding-to-fix map is in `docs/V1.1-IMPROVEMENTS.md` at the repository root.

## Hook map

| Hook | Specialty behavior |
| --- | --- |
| `onRequest` | Handles Agent HTTP dispatch; `/state` and `/configure` are token-guarded in v1.1. `/state` includes specialty status alongside tenant, compliance, calendar and prompt data. |
| `beforeCallStart` | Returns true so an 8 PM+ or Sunday call is accepted at once. |
| `onCallStart` | Computes the time window from `ctx.now` and stores it in state as `booking` plus the window label. |
| `onTurn` | Runs specialty `decide()` first: impulse_booking, after_hours_booking, massage_faq, gift_card_faq or generic_booking. |
| `onCallEnd` | Summarizes the detected window and hold state. |
| `onInterrupt` | Preserves the booking hold and promotes priority if requested. |
| `afterTranscribe` | Normalizes ASR text before booking detection. |
| `beforeSynthesize` | Trims the hold-confirmation text before synthesis. |
| `afterSynthesize` | Documented hook surface; returns audio unchanged. |
| `onStateChanged` | Logs state changes, including window transitions. |
| `scheduleDescriptor` | Immediate `bookingConfirmation` with window and tenant id. |

`status().hooks` reports the Agent/voice hook entries above except `scheduleDescriptor`: `onRequest`, `onStateChanged`, `beforeCallStart`, `onCallStart`, `onTurn`, `onCallEnd`, `onInterrupt`, `afterTranscribe`, `beforeSynthesize` and `afterSynthesize`. `scheduleDescriptor` is an exported specialty helper from `src/specialty.mjs`, not a `status().hooks` entry.

## Rule map

| Rule | Intent | Priority |
| --- | --- | --- |
| `impulse_booking` | `impulse_booking` | `high` |
| `after_hours_booking` | `after_hours_booking` | `high` |
| `massage_faq` | `massage_faq` | `normal` |
| `gift_card_faq` | `gift_card_faq` | `normal` |
| `generic_booking` | `generic_booking` | `normal` |

## Live demo scenarios

| Caller input | Intent | Priority | Outcome |
| --- | --- | --- | --- |
| It's Sunday morning, can I book a massage today? | `impulse_booking` | `high` | Weekend impulse window detected |
| Can you book a deep tissue session tonight at 8pm? | `after_hours_booking` | `high` | After-hours slot held immediately |
| How much does a 60 minute session cost? | `massage_faq` | `normal` | Pricing FAQ deflected |
| Do you have a gift card option? | `gift_card_faq` | `normal` | Gift-card FAQ deflected |

```bash
# From this build's root directory
npm run demo
# open http://localhost:8787
curl http://localhost:8787/api/specialty
curl -X POST http://localhost:8787/api/demo/seed -H 'content-type: application/json' -d '{}'
curl -X POST http://localhost:8787/api/voice/connect -H 'content-type: application/json' -d '{}'
```

The demo is deterministic and credential-free. It never sends real SMS, email, CRM or calendar calls.

## Capacity and capability

- Impulse window is weekend or hour ≥ 20 / < 9, derived from `timeWindow()`; demo scenarios pin their own clocks for reproducibility.
- Cited spa/massage sources report ~42% of booking inquiries outside 9–5 (PitchIt), peak evening calling around 7–11 PM (CallJolt) and a 9–10 AM morning ramp (Mangomint); the build guards the wider 20:00–09:00 impulse window.
- Mangomint's booking dataset puts Friday–Sunday at about 46% of massage appointments (17.65% + 16.76% + 11.69%); the build keeps a 46–50% planning band and weekend calls get immediate holds.
- No staffed desk is required; holds are deterministic and de-duplicated in the service layer.

| Key | Value |
| --- | --- |
| `concurrentCallsPerWorker` | Durable Object per inbound number (horizontal) |
| `impulseWindowAfterHour` | 20 |
| `impulseWindowBeforeHour` | 9 |
| `weekendAllDay` | True |
| `sameMinuteHolds` | True |
| `staffedDeskRequired` | False |
| `bookingIntentOutsideBusinessHoursPct` | 42 |
| `weekendSharePct` | 46-50% |

## Boundaries

- The demo clock is synthetic; production callers supply real time from the request or voice context.
- No therapist-specific availability is invented; hold details remain provider-neutral until a calendar integration is configured.
- Gift-card interest creates a lead-style FAQ event, not a payment action.

## Verification

```bash
# From this build's root directory
npm run verify
npm run build:release
```

v1.1 observed results: `27 ES modules checked`, config checks including `migrations/0002_v1_1.sql`, `72 base checks passed`, `8 specialty checks passed`, Wrangler dry-run success with 14 entries (7 bindings plus 7 environment variables), and a 54-file deterministic release built twice with identical SHA256 values. Exact evidence is in `docs/VERIFICATION-RECORD.md`.

## References

- https://pitchit.ai/blog/spa-after-hours-weekend-booking-statistics
- https://badgerbooking.com/blog/massage-therapy-statistics
- https://mangomint.com/blog/massage-therapy-booking-statistics
- https://calljolt.com/blog/massage-therapy/massage-practice-after-hours-calls-revenue
- https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/

## v1.2 email channel

- Inbound email through Cloudflare Email Routing (`email()` entrypoint) or `POST /webhooks/email/inbound` with `x-webhook-token`.
- Outbound through the Cloudflare `send_email` binding, Resend, SendGrid, Mailgun or a generic webhook; explicit dry-run without credentials.
- Email opt-outs persist in D1 and are honored before any reply; replies are threaded with `In-Reply-To`.
- Per-specialty chat, voice and email scripts plus field-specific email templates live in `src/specialty.mjs`.
- `migrations/0003_v1_2.sql` upgrades existing databases.

## Shipping package

This directory is a ready-to-ship package for AI Receptionist for Massage Parlors v1.2.0:

- `LICENSE`, `COPYRIGHT.md` - MIT license and notices
- `PRIVACY.md`, `TERMS.md` - privacy policy and terms templates (fill the operator fields)
- `SECURITY.md` - auth model, secret inventory, hardening checklist
- `CHANGELOG.md`
- `docs/CONFIGURATION.md` - every binding, variable and secret
- `docs/DEPLOYMENT.md` - deployment options
- `release/` - deterministic deployable zip with recorded SHA256 hashes
