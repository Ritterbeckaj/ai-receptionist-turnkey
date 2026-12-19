# Dental Emergency & New Patient Receptionist

A standalone specialty build derived from the canonical completed stack at `/root/Desktop/ai-receptionist`. It keeps the same multi-tenant Worker, D1 tenant resolution, compliance defaults, tier gates and provider-neutral job layer, but changes the hook logic so the receptionist is oriented to one niche: **Emergency dentists and new-patient acquisition**.

## Niche focus

High-value emergency triage and new-patient booking; cited sources put conservative first-year production near $1,000 and lifetime value at $8,000–$10,000+.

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
| `beforeCallStart` | Returns true; the connection is always accepted so emergency callers are not filtered before triage. |
| `onCallStart` | Sets `lane: triage` and appends the dental-emergency voice addendum before the first spoken turn. |
| `onTurn` | Runs specialty `decide()` first: dental_emergency, new_patient, insurance_faq or pain_booking; falls back to the base answer only when no rule matches. |
| `onCallEnd` | Adds specialty, priority, held slots and compliance model to the call summary. |
| `onInterrupt` | Promotes an urgent caller to `urgent` and logs the priority-preserving action. |
| `afterTranscribe` | Collapses whitespace in ASR output before intent matching. |
| `beforeSynthesize` | Trims phrased text before ElevenLabs/Workers AI synthesis. |
| `afterSynthesize` | Documented hook surface; returns audio unchanged. |
| `onStateChanged` | Logs source changes without altering the Agent state machine. |
| `scheduleDescriptor` | Immediate `priorityFollowUp` payload carrying specialty and tenant id. |

`status().hooks` reports the Agent/voice hook entries above except `scheduleDescriptor`: `onRequest`, `onStateChanged`, `beforeCallStart`, `onCallStart`, `onTurn`, `onCallEnd`, `onInterrupt`, `afterTranscribe`, `beforeSynthesize` and `afterSynthesize`. `scheduleDescriptor` is an exported specialty helper from `src/specialty.mjs`, not a `status().hooks` entry.

## Rule map

| Rule | Intent | Priority |
| --- | --- | --- |
| `dental_emergency` | `dental_emergency` | `urgent` |
| `new_patient` | `new_patient` | `high` |
| `insurance_faq` | `insurance_faq` | `normal` |
| `pain_booking` | `pain_booking` | `high` |

## Live demo scenarios

| Caller input | Intent | Priority | Outcome |
| --- | --- | --- | --- |
| I have swelling and severe tooth pain, can you help? | `dental_emergency` | `urgent` | Priority lane + on-call handoff + same-day hold |
| I'm a new patient, do you have an opening this week? | `new_patient` | `high` | High-value lead captured with a $1,000 conservative first-year value threshold |
| Do you take insurance? | `insurance_faq` | `normal` | FAQ answered from approved vertical pack |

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

- One Durable Object instance per inbound number; horizontal scaling comes from additional tenant numbers, not a single global queue.
- Emergency answer target is 4 seconds, with a structured on-call handoff and an emergency-services fallback in the rule payload.
- Same-day holds are declared as provider-neutral jobs; real calendar writes still require Pro tier and configured credentials.
- Routine insurance questions are answered from the approved vertical pack, removing them from the staff queue.

| Key | Value |
| --- | --- |
| `concurrentCallsPerWorker` | Durable Object per inbound number (horizontal) |
| `emergencyAnswerTargetMs` | 4000 |
| `priorityLanes` | ['emergency', 'new-patient', 'routine'] |
| `onCallHandoff` | True |
| `sameDayHolds` | True |
| `newPatientLtvFloorUsd` | 1000 |

Note: `newPatientLtvFloorUsd` is a conservative booking threshold from `src/specialty.mjs`; it is not a literal lifetime-value estimate.

## Boundaries

- No dental diagnosis is made; urgent anatomical danger signs are routed to emergency services in the reply text.
- Demo mode never sends SMS, email, CRM or calendar calls; all jobs are dry-run payloads.
- Starter tier still gates live booking even when a dental rule matches.

## Verification

```bash
# From this build's root directory
npm run verify
npm run build:release
```

v1.1 observed results: `27 ES modules checked`, config checks including `migrations/0002_v1_1.sql`, `70 base checks passed`, `8 specialty checks passed`, Wrangler dry-run success with 14 entries (7 bindings plus 7 environment variables), and a 54-file deterministic release built twice with identical SHA256 values. Exact evidence is in `docs/VERIFICATION-RECORD.md`.

## References

- https://dentina.ai/articles/improve-dental-patient-conversion-rate/
- https://dentaleconomics.com/practice/article/55385634/the-economics-of-missed-calls-quantifying-revenue-loss-in-dental-practices
- https://trillet.ai/blogs/cost-of-a-missed-call-for-dental-practices
- https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/

## v1.2 email channel

- Inbound email through Cloudflare Email Routing (`email()` entrypoint) or `POST /webhooks/email/inbound` with `x-webhook-token`.
- Outbound through the Cloudflare `send_email` binding, Resend, SendGrid, Mailgun or a generic webhook; explicit dry-run without credentials.
- Email opt-outs persist in D1 and are honored before any reply; replies are threaded with `In-Reply-To`.
- Per-specialty chat, voice and email scripts plus field-specific email templates live in `src/specialty.mjs`.
- `migrations/0003_v1_2.sql` upgrades existing databases.

## Shipping package

This directory is a ready-to-ship package for AI Receptionist for Dental Offices v1.2.0:

- `LICENSE`, `COPYRIGHT.md` - MIT license and notices
- `PRIVACY.md`, `TERMS.md` - privacy policy and terms templates (fill the operator fields)
- `SECURITY.md` - auth model, secret inventory, hardening checklist
- `CHANGELOG.md`
- `docs/CONFIGURATION.md` - every binding, variable and secret
- `docs/DEPLOYMENT.md` - deployment options
- `release/` - deterministic deployable zip with recorded SHA256 hashes
