# Hook map — Dental Emergency & New Patient Receptionist

This file is the compact audit surface for the hook specialization requested in the brief.

| Hook | Specialty behavior |
| --- | --- |
| `onRequest` | Handles Agent HTTP dispatch; `/state` includes specialty status alongside tenant, compliance, calendar and prompt data. |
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

## Injected decision surface

- `decide(message, ctx)` is imported directly by `worker.mjs`, `agent.mjs` and `tools/demo-server.mjs`; `worker-core.mjs` and `service.mjs` receive it through injected hooks/options.
- `worker-core.mjs` exposes `GET /api/specialty` using `status()`.
- `service.mjs` records `specialty` metadata on chat responses and filters duplicate `crm`, `email` and `calendar` jobs from specialty rules.
- `agent.mjs` applies `afterTranscribe` before `decide()` and `beforeSynthesize` after phrasing on voice turns.
- `onCallStart`, `onInterrupt` and `onCallEnd` mutate only declared state/event/summary fields; they do not call providers directly.

## Observable traces

The credential-free voice demo response includes a `hookTrace` array with `onCallStart`, `afterTranscribe`, `onTurn/specialty`, `beforeSynthesize` and `onCallEnd`. The specialty test suite asserts that trace and the `/api/specialty` route.
