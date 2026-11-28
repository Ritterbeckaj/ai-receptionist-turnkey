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

## Hook map

| Hook | Specialty behavior |
| --- | --- |
| `onRequest` | Handles Agent HTTP dispatch; `/state` includes specialty status alongside tenant, compliance, calendar and prompt data. |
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
cd "/home/aj/Desktop/final ai receptionists/medical"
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
cd "/home/aj/Desktop/final ai receptionists/medical"
npm run verify
```

`npm run verify` runs syntax checks, the base suite, the specialty suite, a Wrangler dry-run and a deterministic release build. Exact results are recorded in `docs/VERIFICATION-RECORD.md`.

## References

- https://www.mgma.com/mgma-stats/how-s-it-going-at-your-medical-practice-s-front-desk-
- https://medphone.ai/blog/medical-office-hold-times/
- https://www.healthtalkai.com/healthcare-front-desk-burnout-the-hidden-cost-practices-cant-afford-to-ignore/
- https://info.pmimd.com/blog/the-front-desk-first-impression-tips-for-improving-the-patient-experience
- https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/
