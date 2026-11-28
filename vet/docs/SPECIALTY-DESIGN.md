# Veterinary Overflow & Triage Receptionist — Specialty Design

## 1. Actual workflow analyzed before implementation

- The inbound tenant number resolves the clinic first; the specialty voice addendum explicitly asks callers to say 'emergency' when danger signs are present.
- The emergency rule is first and emits both triage and on-call-handoff events with a nearest-emergency-hospital fallback.
- Routine refill requests are logged without a staff call bridge; vaccine and hours questions are answered from the approved vertical pack.
- Wellness exam requests create a standard booking hold, preserving the original tier and provider gates.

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

## 4. Capacity and capability assessment

- Scheduling is reported as 35.6% of business-hours veterinary calls; the wellness rule captures that lane without staff intervention.
- After-hours emergencies are reported at roughly 3.5× the business-hours rate; the urgent lane answers in a 3-second target window.
- Refill and vaccine FAQs are deflected from the live queue while remaining logged as structured events.
- The on-call route is a handoff payload, not a claim that a clinician is always available; the tenant must configure that route.

### Declared capacity metadata

| Key | Value |
| --- | --- |
| `concurrentCallsPerWorker` | Durable Object per inbound number (horizontal) |
| `emergencyAnswerTargetMs` | 3000 |
| `lanes` | ['emergency', 'triage', 'routine', 'refill'] |
| `onCallHandoff` | True |
| `overflowQueue` | True |
| `businessHoursSchedulingSharePct` | 35.6 |
| `afterHoursUrgencyMultiplier` | 3.5 |

### KPIs

- Emergency routed to on-call in <3s
- Routine refill/vaccine calls deflected
- Wellness exams held after hours
- Abandoned overflow calls recovered

## 5. Safety, compliance and tier invariants

- No diagnosis is offered; the reply tells callers with breathing failure or collapse to go to the nearest emergency hospital.
- Prescription refills are logged for the pharmacy team, not approved by the agent.
- Live calendar writes require Pro tier and credentials.

Additional invariants retained from the base:

- AI disclosure is always included; recording consent is withheld until consent is explicit.
- Unspecified jurisdiction uses the conservative all-party consent model; tenant overrides win.
- `STOP` / opt-out is handled before any SMS side effect.
- Starter tier cannot create live booking side effects even when a specialty rule matched.
- D1 stores only `calendar_api_key_ref`; actual secrets remain in Worker bindings.

## 6. Sources

- https://puppilot.co/research
- https://puppilot.co/research/veterinary-phone-line/why-pet-owners-call
- https://puppilot.co/research/veterinary-phone-line/after-hours-calls
- https://puppilot.co/resources/insights/after-hours-q4-2025
- https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/

Cloudflare hook names and signatures were checked against the official voice documentation and the Agents lifecycle documentation. All listed URLs were checked during verification; exact status codes are in `docs/VERIFICATION-RECORD.md`.
