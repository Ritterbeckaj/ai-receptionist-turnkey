# Dental Emergency & New Patient Receptionist — Specialty Design

## 1. Actual workflow analyzed before implementation

- Tenant resolution still happens first from the inbound `To` number; the compliance greeting is composed before any specialty text is appended.
- The rule order is emergency → new patient → insurance FAQ → routine pain/hygiene booking, so a swelling/tooth-pain caller is never treated as a normal FAQ.
- Emergency turns emit an on-call handoff payload and a same-day hold; new-patient turns emit a lead plus CRM/calendar declarations with a conservative $1,000 first-year-value floor.
- Voice hooks add an emergency-first addendum at call start, preserve priority on interrupt, and enrich the call summary at hangup.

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

## 4. Capacity and capability assessment

- One Durable Object instance per inbound number; horizontal scaling comes from additional tenant numbers, not a single global queue.
- Emergency answer target is 4 seconds, with a structured on-call handoff and an emergency-services fallback in the rule payload.
- Same-day holds are declared as provider-neutral jobs; real calendar writes still require Pro tier and configured credentials.
- Routine insurance questions are answered from the approved vertical pack, removing them from the staff queue.

### Declared capacity metadata

| Key | Value |
| --- | --- |
| `concurrentCallsPerWorker` | Durable Object per inbound number (horizontal) |
| `emergencyAnswerTargetMs` | 4000 |
| `priorityLanes` | ['emergency', 'new-patient', 'routine'] |
| `onCallHandoff` | True |
| `sameDayHolds` | True |
| `newPatientLtvFloorUsd` | 1000 |

Note: `newPatientLtvFloorUsd` is a conservative booking threshold from `src/specialty.mjs`; it is not a literal lifetime-value estimate.

### KPIs

- Emergency answered in <4s with on-call handoff
- Conservative first-year value captured ≥ $1,000 per booking
- Same-day pain-slot hold rate
-  FAQ-to-staff deflection rate

## 5. Safety, compliance and tier invariants

- No dental diagnosis is made; urgent anatomical danger signs are routed to emergency services in the reply text.
- Demo mode never sends SMS, email, CRM or calendar calls; all jobs are dry-run payloads.
- Starter tier still gates live booking even when a dental rule matches.

Additional invariants retained from the base:

- AI disclosure is always included; recording consent is withheld until consent is explicit.
- Unspecified jurisdiction uses the conservative all-party consent model; tenant overrides win.
- `STOP` / opt-out is handled before any SMS side effect.
- Starter tier cannot create live booking side effects even when a specialty rule matched.
- D1 stores only `calendar_api_key_ref`; actual secrets remain in Worker bindings.

## 6. Sources

- https://dentina.ai/articles/improve-dental-patient-conversion-rate/
- https://dentaleconomics.com/practice/article/55385634/the-economics-of-missed-calls-quantifying-revenue-loss-in-dental-practices
- https://trillet.ai/blogs/cost-of-a-missed-call-for-dental-practices
- https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/

Cloudflare hook names and signatures were checked against the official voice documentation and the Agents lifecycle documentation. All listed URLs were checked during verification; exact status codes are in `docs/VERIFICATION-RECORD.md`.
