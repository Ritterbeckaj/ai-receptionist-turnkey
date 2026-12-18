# Chiropractic Recurring Care Receptionist — Specialty Design

## 1. Actual workflow analyzed before implementation

- Tenant and compliance resolution remain unchanged; the specialty layer only changes what the receptionist prioritizes after greeting.
- Rescheduling language is matched before generic booking, so recurring-series changes stay in a self-service lane instead of becoming a staff callback.
- Recall language produces both a recall-candidate event and a 48-hour follow-up descriptor; new patients are captured 24/7 with an exam hold.
- On interrupt, the recurring lane is preserved rather than resetting the conversation to generic triage.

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

## 4. Capacity and capability assessment

- Self-service rescheduling is the primary lane; recall candidates are queued for a 48-hour follow-up rather than a live transfer.
- Cited chiropractic sources put no-show rates at 15–25% (ChiroCat) and 15–20% (ChiroSpring); this build keeps a conservative 12–25% planning band and targets the routine slice of that volume.
- New-patient intake works 24/7 because it is deterministic rule logic, not staff-dependent phrasing.
- Provider-neutral jobs keep CRM/calendar side effects deduplicated behind the canonical service layer.

### Declared capacity metadata

| Key | Value |
| --- | --- |
| `concurrentCallsPerWorker` | Durable Object per inbound number (horizontal) |
| `rescheduleTargetMs` | 3000 |
| `lanes` | ['reschedule', 'recall', 'new-patient', 'routine'] |
| `recallQueue` | True |
| `intake247` | True |
| `noShowBandPct` | 12-25% conservative planning band |

### KPIs

- Routine reschedules completed without staff
- Recall candidates reactivated per week
- No-show reduction versus baseline
- After-hours intakes captured

## 5. Safety, compliance and tier invariants

- Clinical decisions about adjustment plans are never made by the agent.
- Actual series modification still requires a configured calendar provider and Pro tier.
- Recall timing shown in the demo is a deterministic follow-up descriptor, not a clinical recommendation.

Additional invariants retained from the base:

- AI disclosure is always included; recording consent is withheld until consent is explicit.
- Unspecified jurisdiction uses the conservative all-party consent model; tenant overrides win.
- `STOP` / opt-out is handled before any SMS side effect.
- Starter tier cannot create live booking side effects even when a specialty rule matched.
- D1 stores only `calendar_api_key_ref`; actual secrets remain in Worker bindings.

## 6. Sources

- https://chirocat.com/blog/how-to-reduce-no-shows-in-your-chiropractic-practice
- https://prymepractice.com/blog/chiropractic-no-show-rate
- https://chirospring.com/articles/reduce-patient-no-shows
- https://www.trackstat.org/news/chiropractic-software-simplifies-appointment-scheduling/
- https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/

Cloudflare hook names and signatures were checked against the official voice documentation and the Agents lifecycle documentation. All listed URLs were checked during verification; exact status codes are in `docs/VERIFICATION-RECORD.md`.
