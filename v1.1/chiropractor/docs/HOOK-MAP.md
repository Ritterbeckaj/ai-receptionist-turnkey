# Hook map — Chiropractic Recurring Care Receptionist

This file is the compact audit surface for the hook specialization requested in the brief.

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

## Injected decision surface

- `decide(message, ctx)` is imported directly by `worker.mjs`, `agent.mjs` and `tools/demo-server.mjs`; `worker-core.mjs` and `service.mjs` receive it through injected hooks/options.
- `worker-core.mjs` exposes `GET /api/specialty` using `status()`.
- `service.mjs` records `specialty` metadata on chat responses and filters duplicate `crm`, `email` and `calendar` jobs from specialty rules.
- `agent.mjs` applies `afterTranscribe` before `decide()` and `beforeSynthesize` after phrasing on voice turns.
- `onCallStart`, `onInterrupt` and `onCallEnd` mutate only declared state/event/summary fields; they do not call providers directly.

## Observable traces

The credential-free voice demo response includes a `hookTrace` array with `onCallStart`, `afterTranscribe`, `onTurn/specialty`, `beforeSynthesize` and `onCallEnd`. The specialty test suite asserts that trace and the `/api/specialty` route.
