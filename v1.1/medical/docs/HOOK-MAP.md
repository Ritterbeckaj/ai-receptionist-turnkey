# Hook map — Medical Front-Desk Deflection Receptionist

This file is the compact audit surface for the hook specialization requested in the brief.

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

## Injected decision surface

- `decide(message, ctx)` is imported directly by `worker.mjs`, `agent.mjs` and `tools/demo-server.mjs`; `worker-core.mjs` and `service.mjs` receive it through injected hooks/options.
- `worker-core.mjs` exposes `GET /api/specialty` using `status()`.
- `service.mjs` records `specialty` metadata on chat responses and filters duplicate `crm`, `email` and `calendar` jobs from specialty rules.
- `agent.mjs` applies `afterTranscribe` before `decide()` and `beforeSynthesize` after phrasing on voice turns.
- `onCallStart`, `onInterrupt` and `onCallEnd` mutate only declared state/event/summary fields; they do not call providers directly.

## Observable traces

The credential-free voice demo response includes a `hookTrace` array with `onCallStart`, `afterTranscribe`, `onTurn/specialty`, `beforeSynthesize` and `onCallEnd`. The specialty test suite asserts that trace and the `/api/specialty` route.
