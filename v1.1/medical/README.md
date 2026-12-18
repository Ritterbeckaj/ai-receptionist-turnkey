# Medical Front-Desk Deflection Receptionist

A standalone specialty build derived from the canonical completed stack at `/root/Desktop/ai-receptionist`. It keeps the same multi-tenant Worker, D1 tenant resolution, compliance defaults, tier gates and provider-neutral job layer, but changes the hook logic so the receptionist is oriented to one niche: **Front-desk deflection without hold**.

## Niche focus

Cut hold-out times and front-desk burnout by resolving hours, directions, insurance FAQs and basic appointment requests without a staff bridge.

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
| `beforeCallStart` | Returns true; routine callers are never blocked behind a hold check. |
| `onCallStart` | Sets `lane: faq`, `queueWaitSeconds: 0`, and announces the supported routine topics. |
| `onTurn` | Runs specialty `decide()` first: clinical_escalation, medical_hours, directions_faq, medical_insurance or appointment_request. |
| `onCallEnd` | Summarizes FAQ deflection count and escalation state. |
| `onInterrupt` | Preserves the request without hold and promotes urgent calls. |
| `afterTranscribe` | Normalizes ASR text before symptom/faq matching. |
| `beforeSynthesize` | Trims phrased text before synthesis. |
| `afterSynthesize` | Documented hook surface; returns audio unchanged. |
| `onStateChanged` | Logs state-source changes for staffing analytics. |
| `scheduleDescriptor` | Immediate `appointmentRequestFollowUp` with the appointment lane and tenant id. |

`status().hooks` reports the Agent/voice hook entries above except `scheduleDescriptor`: `onRequest`, `onStateChanged`, `beforeCallStart`, `onCallStart`, `onTurn`, `onCallEnd`, `onInterrupt`, `afterTranscribe`, `beforeSynthesize` and `afterSynthesize`. `scheduleDescriptor` is an exported specialty helper from `src/specialty.mjs`, not a `status().hooks` entry.

## Rule map

| Rule | Intent | Priority |
| --- | --- | --- |
| `clinical_escalation` | `clinical_escalation` | `urgent` |
| `medical_hours` | `medical_hours` | `normal` |
| `directions_faq` | `directions_faq` | `normal` |
| `medical_insurance` | `medical_insurance` | `normal` |
| `appointment_request` | `appointment_request` | `high` |

## Live demo scenarios

| Caller input | Intent | Priority | Outcome |
| --- | --- | --- | --- |
| What are your hours tomorrow? | `medical_hours` | `normal` | Hours FAQ deflected |
| How do I get to your office from the highway? | `directions_faq` | `normal` | Directions answered from tenant facts |
| Do you accept my PPO plan? | `medical_insurance` | `normal` | Insurance FAQ deflected |
| I'd like to request an appointment next week | `appointment_request` | `high` | Basic request captured, no hold |
| I have chest pain and cannot breathe | `clinical_escalation` | `urgent` | Safety boundary + nurse line handoff |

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

- The routine path is designed for zero staff bridge; the first-answer target is 2.5 seconds in the deterministic demo.
- Public VA guidance targets a 30-second average speed of answer and ≤5% abandonment; Medicare Advantage sources cite a 2-minute hold target and 80% answered in 30 seconds.
- Burnout evidence from MGMA and health-workforce reporting motivates FAQ deflection rather than a larger hold queue.
- Appointment requests are captured structurally; requests are not confirmed as clinical bookings.

| Key | Value |
| --- | --- |
| `concurrentCallsPerWorker` | Durable Object per inbound number (horizontal) |
| `firstAnswerTargetMs` | 2500 |
| `lanes` | ['faq', 'appointment', 'insurance', 'clinical-escalation'] |
| `concurrentCallers` | one agent instance per caller; no queue wait for routine work |
| `vaAnswerTargetSeconds` | 30 |
| `medicareAdvantageHoldTargetMinutes` | 2 |
| `staffBridgeForRoutine` | False |

## Boundaries

- No clinical advice or symptom interpretation is given; chest pain, breathing difficulty, stroke signs and similar inputs trigger emergency services.
- Insurance acceptance language comes from the approved vertical pack; plan-specific eligibility still requires staff verification.
- Directions use tenant address/greeting facts when present and otherwise fall back to the vertical pack.

## Verification

```bash
# From this build's root directory
npm run verify
npm run build:release
```

v1.1 observed results: `27 ES modules checked`, config checks including `migrations/0002_v1_1.sql`, `59 base checks passed`, `8 specialty checks passed`, Wrangler dry-run success with 13 entries (7 bindings plus 6 environment variables), and a 54-file deterministic release built twice with identical SHA256 values. Exact evidence is in `docs/VERIFICATION-RECORD.md`.

## References

- https://www.mgma.com/mgma-stats/how-s-it-going-at-your-medical-practice-s-front-desk-
- https://medphone.ai/blog/medical-office-hold-times/
- https://www.healthtalkai.com/healthcare-front-desk-burnout-the-hidden-cost-practices-cant-afford-to-ignore/
- https://info.pmimd.com/blog/the-front-desk-first-impression-tips-for-improving-the-patient-experience
- https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/
