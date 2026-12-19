# Chiropractic Recurring Care Receptionist

A standalone specialty build derived from the canonical completed stack at `/root/Desktop/ai-receptionist`. It keeps the same multi-tenant Worker, D1 tenant resolution, compliance defaults, tier gates and provider-neutral job layer, but changes the hook logic so the receptionist is oriented to one niche: **Recurring adjustment plans and recall recovery**.

## Niche focus

Routine rescheduling, recall reactivation and 24/7 new-patient intake for recurring adjustment plans.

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
| `beforeCallStart` | Returns true so after-hours reschedule calls are accepted immediately. |
| `onCallStart` | Sets `lane: reschedule` and announces that recurring adjustments can be moved without waiting for the desk. |
| `onTurn` | Runs specialty `decide()` first: chiro_reschedule, recall_candidate, new_patient_intake, insurance_faq or chiro_booking. |
| `onCallEnd` | Summarizes the active lane and holds; no-show/recall context is retained for reporting. |
| `onInterrupt` | Preserves recurring context and keeps the lane at `reschedule` unless the caller becomes urgent. |
| `afterTranscribe` | Normalizes whitespace before matching 'move my adjustment' style phrases. |
| `beforeSynthesize` | Trims phrased text before synthesis. |
| `afterSynthesize` | Documented hook surface; returns audio unchanged. |
| `onStateChanged` | Logs state-source changes for observability. |
| `scheduleDescriptor` | Immediate `recallFollowUp` callback with specialty, lane and tenant id. |

`status().hooks` reports the Agent/voice hook entries above except `scheduleDescriptor`: `onRequest`, `onStateChanged`, `beforeCallStart`, `onCallStart`, `onTurn`, `onCallEnd`, `onInterrupt`, `afterTranscribe`, `beforeSynthesize` and `afterSynthesize`. `scheduleDescriptor` is an exported specialty helper from `src/specialty.mjs`, not a `status().hooks` entry.

## Rule map

| Rule | Intent | Priority |
| --- | --- | --- |
| `chiro_reschedule` | `chiro_reschedule` | `high` |
| `recall_candidate` | `recall_candidate` | `normal` |
| `new_patient_intake` | `new_patient_intake` | `high` |
| `insurance_faq` | `insurance_faq` | `normal` |
| `chiro_booking` | `chiro_booking` | `normal` |

## Live demo scenarios

| Caller input | Intent | Priority | Outcome |
| --- | --- | --- | --- |
| I need to move my adjustment from Thursday to Monday | `chiro_reschedule` | `high` | Routine reschedule handled without staff |
| It has been six weeks since my last visit, should I come back? | `recall_candidate` | `normal` | Recall candidate queued with follow-up job |
| I have never been to a chiropractor before | `new_patient_intake` | `high` | 24/7 intake captured |
| Do you take insurance? | `insurance_faq` | `normal` | FAQ answered from vertical pack |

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

- Self-service rescheduling is the primary lane; recall candidates are queued for a 48-hour follow-up rather than a live transfer.
- Cited chiropractic sources put no-show rates at 15–25% (ChiroCat) and 15–20% (ChiroSpring); this build keeps a conservative 12–25% planning band and targets the routine slice of that volume.
- New-patient intake works 24/7 because it is deterministic rule logic, not staff-dependent phrasing.
- Provider-neutral jobs keep CRM/calendar side effects deduplicated behind the canonical service layer.

| Key | Value |
| --- | --- |
| `concurrentCallsPerWorker` | Durable Object per inbound number (horizontal) |
| `rescheduleTargetMs` | 3000 |
| `lanes` | ['reschedule', 'recall', 'new-patient', 'routine'] |
| `recallQueue` | True |
| `intake247` | True |
| `noShowBandPct` | 12-25% conservative planning band |

## Boundaries

- Clinical decisions about adjustment plans are never made by the agent.
- Actual series modification still requires a configured calendar provider and Pro tier.
- Recall timing shown in the demo is a deterministic follow-up descriptor, not a clinical recommendation.

## Verification

```bash
# From this build's root directory
npm run verify
npm run build:release
```

v1.1 observed results: `27 ES modules checked`, config checks including `migrations/0002_v1_1.sql`, `71 base checks passed`, `8 specialty checks passed`, Wrangler dry-run success with 14 entries (7 bindings plus 7 environment variables), and a 54-file deterministic release built twice with identical SHA256 values. Exact evidence is in `docs/VERIFICATION-RECORD.md`.

## References

- https://chirocat.com/blog/how-to-reduce-no-shows-in-your-chiropractic-practice
- https://prymepractice.com/blog/chiropractic-no-show-rate
- https://chirospring.com/articles/reduce-patient-no-shows
- https://www.trackstat.org/news/chiropractic-software-simplifies-appointment-scheduling/
- https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/

## v1.2 email channel

- Inbound email through Cloudflare Email Routing (`email()` entrypoint) or `POST /webhooks/email/inbound` with `x-webhook-token`.
- Outbound through the Cloudflare `send_email` binding, Resend, SendGrid, Mailgun or a generic webhook; explicit dry-run without credentials.
- Email opt-outs persist in D1 and are honored before any reply; replies are threaded with `In-Reply-To`.
- Per-specialty chat, voice and email scripts plus field-specific email templates live in `src/specialty.mjs`.
- `migrations/0003_v1_2.sql` upgrades existing databases.

## Shipping package

This directory is a ready-to-ship package for AI Receptionist for Chiropractic Offices v1.2.0:

- `LICENSE`, `COPYRIGHT.md` - MIT license and notices
- `PRIVACY.md`, `TERMS.md` - privacy policy and terms templates (fill the operator fields)
- `SECURITY.md` - auth model, secret inventory, hardening checklist
- `CHANGELOG.md`
- `docs/CONFIGURATION.md` - every binding, variable and secret
- `docs/DEPLOYMENT.md` - deployment options
- `release/` - deterministic deployable zip with recorded SHA256 hashes
