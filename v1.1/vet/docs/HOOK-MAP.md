# Hook map — Veterinary Overflow & Triage Receptionist

This file is the compact audit surface for the hook specialization requested in the brief.

| Hook | Specialty behavior |
| --- | --- |
| `onRequest` | Handles Agent HTTP dispatch; `/state` includes specialty status alongside tenant, compliance, calendar and prompt data. |
| `beforeCallStart` | Returns true; overflow calls are accepted before any staff availability check. |
| `onCallStart` | Sets `lane: triage` and announces breathing/collapse/seizure/poisoning routing guidance. |
| `onTurn` | Runs specialty `decide()` first: vet_emergency, refill_request, vaccine_faq, wellness_booking or hours_faq. |
| `onCallEnd` | Records routed-to and priority in the summary. |
| `onInterrupt` | Keeps the on-call route when urgent; otherwise rechecks triage context. |
| `afterTranscribe` | Normalizes ASR text before emergency keyword matching. |
| `beforeSynthesize` | Trims text before synthesis so emergency instructions are not padded. |
| `afterSynthesize` | Documented hook surface; returns audio unchanged. |
| `onStateChanged` | Logs state changes for call-quality review. |
| `scheduleDescriptor` | Immediate `triageFollowUp` carrying the on-call route. |

`status().hooks` reports the Agent/voice hook entries above except `scheduleDescriptor`: `onRequest`, `onStateChanged`, `beforeCallStart`, `onCallStart`, `onTurn`, `onCallEnd`, `onInterrupt`, `afterTranscribe`, `beforeSynthesize` and `afterSynthesize`. `scheduleDescriptor` is an exported specialty helper from `src/specialty.mjs`, not a `status().hooks` entry.

## Injected decision surface

- `decide(message, ctx)` is imported directly by `worker.mjs`, `agent.mjs` and `tools/demo-server.mjs`; `worker-core.mjs` and `service.mjs` receive it through injected hooks/options.
- `worker-core.mjs` exposes `GET /api/specialty` using `status()`.
- `service.mjs` records `specialty` metadata on chat responses and filters duplicate `crm`, `email` and `calendar` jobs from specialty rules.
- `agent.mjs` applies `afterTranscribe` before `decide()` and `beforeSynthesize` after phrasing on voice turns.
- `onCallStart`, `onInterrupt` and `onCallEnd` mutate only declared state/event/summary fields; they do not call providers directly.

## Observable traces

The credential-free voice demo response includes a `hookTrace` array with `onCallStart`, `afterTranscribe`, `onTurn/specialty`, `beforeSynthesize` and `onCallEnd`. The specialty test suite asserts that trace and the `/api/specialty` route.
