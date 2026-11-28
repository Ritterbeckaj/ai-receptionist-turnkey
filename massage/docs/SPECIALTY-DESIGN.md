# Massage After-Hours Booking Receptionist — Specialty Design

## 1. Actual workflow analyzed before implementation

- Tenant/compliance setup is unchanged; the decisive new input is `now`, supplied by HTTP/voice callers and pinned by the demo clock.
- The impulse rule fires only in weekend or after-hours windows and explicitly excludes FAQ language, so a pricing question does not become a booking hold.
- Explicit late-night wording uses the after-hours rule; generic weekend wording uses the impulse rule; both create immediate holds.
- Call-start state records the detected window, and interrupt preserves the hold instead of restarting the conversation.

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

## 4. Capacity and capability assessment

- Impulse window is weekend or hour ≥ 20 / < 9, derived from `timeWindow()`; demo scenarios pin their own clocks for reproducibility.
- Cited spa/massage sources report ~42% of booking inquiries outside 9–5 (PitchIt), peak evening calling around 7–11 PM (CallJolt) and a 9–10 AM morning ramp (Mangomint); the build guards the wider 20:00–09:00 impulse window.
- Mangomint's booking dataset puts Friday–Sunday at about 46% of massage appointments (17.65% + 16.76% + 11.69%); the build keeps a 46–50% planning band and weekend calls get immediate holds.
- No staffed desk is required; holds are deterministic and de-duplicated in the service layer.

### Declared capacity metadata

| Key | Value |
| --- | --- |
| `concurrentCallsPerWorker` | Durable Object per inbound number (horizontal) |
| `impulseWindowAfterHour` | 20 |
| `impulseWindowBeforeHour` | 9 |
| `weekendAllDay` | True |
| `sameMinuteHolds` | True |
| `staffedDeskRequired` | False |
| `bookingIntentOutsideBusinessHoursPct` | 42 |
| `weekendSharePct` | 46-50% |

### KPIs

- After-hours booking requests held in <5s
- Weekend / Sunday morning capture rate
- Impulse-window conversion
- Desk-staff interruptions avoided

## 5. Safety, compliance and tier invariants

- The demo clock is synthetic; production callers supply real time from the request or voice context.
- No therapist-specific availability is invented; hold details remain provider-neutral until a calendar integration is configured.
- Gift-card interest creates a lead-style FAQ event, not a payment action.

Additional invariants retained from the base:

- AI disclosure is always included; recording consent is withheld until consent is explicit.
- Unspecified jurisdiction uses the conservative all-party consent model; tenant overrides win.
- `STOP` / opt-out is handled before any SMS side effect.
- Starter tier cannot create live booking side effects even when a specialty rule matched.
- D1 stores only `calendar_api_key_ref`; actual secrets remain in Worker bindings.

## 6. Sources

- https://pitchit.ai/blog/spa-after-hours-weekend-booking-statistics
- https://badgerbooking.com/blog/massage-therapy-statistics
- https://mangomint.com/blog/massage-therapy-booking-statistics
- https://calljolt.com/blog/massage-therapy/massage-practice-after-hours-calls-revenue
- https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/

Cloudflare hook names and signatures were checked against the official voice documentation and the Agents lifecycle documentation. All listed URLs were checked during verification; exact status codes are in `docs/VERIFICATION-RECORD.md`.
