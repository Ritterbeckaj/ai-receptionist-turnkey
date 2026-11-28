# Medical Front-Desk Deflection Receptionist — Specialty Design

## 1. Actual workflow analyzed before implementation

- Tenant resolution and compliance greeting remain first; the specialty patient-facing addendum promises no hold for routine work.
- Clinical symptoms are matched before any FAQ or appointment rule, producing an emergency-services boundary and nurse-line handoff.
- Hours, directions and insurance questions are fully deflected from the staff queue; only basic appointment requests create a hold.
- The call-start state sets `queueWaitSeconds: 0`, and interrupt preserves the request instead of putting the caller back in a queue.

The base workflow is preserved: `worker.mjs` → `worker-core.mjs` → `service.mjs` → `receptionist.mjs`, with Agent/voice turns routed through `agent.mjs`. The specialty layer is an injected decision function, not a replacement service, so tier gates, opt-out, consent, tenant routing and job providers are not bypassed.

## 2. Decision path

```text
HTTP / Agent / voice input
  → tenant + compliance resolution
  → compose greeting
  → specialty decide(message, context)
      → first matching niche rule (events/jobs/booking/routing/lead)
      → tier gate re-applied
      → base answer only if no rule matches
  → phrase (optional model, facts unchanged)
  → deterministic events + de-duplicated jobs
  → reply / TTS / call summary
```

## 3. Hook-by-hook changes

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

## 4. Capacity and capability assessment

- The routine path is designed for zero staff bridge; the first-answer target is 2.5 seconds in the deterministic demo.
- Public VA guidance targets a 30-second average speed of answer and ≤5% abandonment; Medicare Advantage sources cite a 2-minute hold target and 80% answered in 30 seconds.
- Burnout evidence from MGMA and health-workforce reporting motivates FAQ deflection rather than a larger hold queue.
- Appointment requests are captured structurally; requests are not confirmed as clinical bookings.

### Declared capacity metadata

| Key | Value |
| --- | --- |
| `concurrentCallsPerWorker` | Durable Object per inbound number (horizontal) |
| `firstAnswerTargetMs` | 2500 |
| `lanes` | ['faq', 'appointment', 'insurance', 'clinical-escalation'] |
| `concurrentCallers` | one agent instance per caller; no queue wait for routine work |
| `vaAnswerTargetSeconds` | 30 |
| `medicareAdvantageHoldTargetMinutes` | 2 |
| `staffBridgeForRoutine` | False |

### KPIs

- Routine FAQ resolved with zero staff transfer
- Average speed of answer for routine requests
- Appointment requests captured without hold
- Repeat calls avoided per 100 calls

## 5. Safety, compliance and tier invariants

- No clinical advice or symptom interpretation is given; chest pain, breathing difficulty, stroke signs and similar inputs trigger emergency services.
- Insurance acceptance language comes from the approved vertical pack; plan-specific eligibility still requires staff verification.
- Directions use tenant address/greeting facts when present and otherwise fall back to the vertical pack.

Additional invariants retained from the base:

- AI disclosure is always included; recording consent is withheld until consent is explicit.
- Unspecified jurisdiction uses the conservative all-party consent model; tenant overrides win.
- `STOP` / opt-out is handled before any SMS side effect.
- Starter tier cannot create live booking side effects even when a specialty rule matched.
- D1 stores only `calendar_api_key_ref`; actual secrets remain in Worker bindings.

## 6. Sources

- https://www.mgma.com/mgma-stats/how-s-it-going-at-your-medical-practice-s-front-desk-
- https://medphone.ai/blog/medical-office-hold-times/
- https://www.healthtalkai.com/healthcare-front-desk-burnout-the-hidden-cost-practices-cant-afford-to-ignore/
- https://info.pmimd.com/blog/the-front-desk-first-impression-tips-for-improving-the-patient-experience
- https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/

Cloudflare hook names and signatures were checked against the official voice documentation and the Agents lifecycle documentation. All listed URLs were checked during verification; exact status codes are in `docs/VERIFICATION-RECORD.md`.
