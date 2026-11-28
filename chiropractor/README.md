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

## Hook map

| Hook | Specialty behavior |
| --- | --- |
| `onRequest` | Handles Agent HTTP dispatch; `/state` includes specialty status alongside tenant, compliance, calendar and prompt data. |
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
cd "/home/aj/Desktop/final ai receptionists/chiropractor"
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
cd "/home/aj/Desktop/final ai receptionists/chiropractor"
npm run verify
```

`npm run verify` runs syntax checks, the base suite, the specialty suite, a Wrangler dry-run and a deterministic release build. Exact results are recorded in `docs/VERIFICATION-RECORD.md`.

## References

- https://chirocat.com/blog/how-to-reduce-no-shows-in-your-chiropractic-practice
- https://prymepractice.com/blog/chiropractic-no-show-rate
- https://chirospring.com/articles/reduce-patient-no-shows
- https://www.trackstat.org/news/chiropractic-software-simplifies-appointment-scheduling/
- https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/
