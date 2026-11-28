# Hook map — Massage After-Hours Booking Receptionist

This file is the compact audit surface for the hook specialization requested in the brief.

| Hook | Specialty behavior |
| --- | --- |
| `onRequest` | Handles Agent HTTP dispatch; `/state` includes specialty status alongside tenant, compliance, calendar and prompt data. |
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

## Injected decision surface

- `decide(message, ctx)` is imported directly by `worker.mjs`, `agent.mjs` and `tools/demo-server.mjs`; `worker-core.mjs` and `service.mjs` receive it through injected hooks/options.
- `worker-core.mjs` exposes `GET /api/specialty` using `status()`.
- `service.mjs` records `specialty` metadata on chat responses and filters duplicate `crm`, `email` and `calendar` jobs from specialty rules.
- `agent.mjs` applies `afterTranscribe` before `decide()` and `beforeSynthesize` after phrasing on voice turns.
- `onCallStart`, `onInterrupt` and `onCallEnd` mutate only declared state/event/summary fields; they do not call providers directly.

## Observable traces

The credential-free voice demo response includes a `hookTrace` array with `onCallStart`, `afterTranscribe`, `onTurn/specialty`, `beforeSynthesize` and `onCallEnd`. The specialty test suite asserts that trace and the `/api/specialty` route.
