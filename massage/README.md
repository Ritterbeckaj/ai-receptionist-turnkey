# Massage After-Hours Booking Receptionist

A standalone specialty build derived from the canonical completed stack at `/root/Desktop/ai-receptionist`. It keeps the same multi-tenant Worker, D1 tenant resolution, compliance defaults, tier gates and provider-neutral job layer, but changes the hook logic so the receptionist is oriented to one niche: **After-hours and weekend impulse bookings**.

## Niche focus

Capture impulsive 8 PM+ and Sunday-morning bookings while no one is at the desk.

## What changed from the base

- `src/specialty-core.mjs` adds first-match rule execution, tier-gate preservation, compliance events, handoff payloads, capacity reporting and a time-window helper. It has no `cloudflare:` imports, so Node tests exercise the real logic.
- `src/specialty.mjs` defines this build's rules, scenarios, references and hook outputs.
- `src/service.mjs`, `src/worker-core.mjs`, `src/worker.mjs` and `src/agent.mjs` inject `decide()` into HTTP chat, Agent chat and voice turns; canonical CRM/email/calendar jobs are deduplicated.
- `GET /api/specialty` exposes hook names, capacity, KPIs, rules, scenarios and references without credentials.
- `tools/demo-server.mjs` and `public/` render a deterministic, credential-free live demo driven by this build's scenarios.

## Hook map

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

## Rule map

| Rule | Intent | Priority |
| --- | --- | --- |
| `impulse_booking` | `impulse_booking` | `high` |
| `after_hours_booking` | `after_hours_booking` | `high` |
| `massage_faq` | `massage_faq` | `normal` |
| `gift_card_faq` | `gift_card_faq` | `normal` |
| `generic_booking` | `generic_booking` | `normal` |

## Live demo scenarios

| Caller input | Intent | Priority | Outcome |
| --- | --- | --- | --- |
| It's Sunday morning, can I book a massage today? | `impulse_booking` | `high` | Weekend impulse window detected |
| Can you book a deep tissue session tonight at 8pm? | `after_hours_booking` | `high` | After-hours slot held immediately |
| How much does a 60 minute session cost? | `massage_faq` | `normal` | Pricing FAQ deflected |
| Do you have a gift card option? | `gift_card_faq` | `normal` | Gift-card FAQ deflected |

```bash
cd "/home/aj/Desktop/final ai receptionists/massage"
npm run demo
# open http://localhost:8787
curl http://localhost:8787/api/specialty
curl -X POST http://localhost:8787/api/demo/seed -H 'content-type: application/json' -d '{}'
curl -X POST http://localhost:8787/api/voice/connect -H 'content-type: application/json' -d '{}'
```

The demo is deterministic and credential-free. It never sends real SMS, email, CRM or calendar calls.

## Capacity and capability

- Impulse window is weekend or hour ≥ 20 / < 9, derived from `timeWindow()`; demo scenarios pin their own clocks for reproducibility.
- Cited spa/massage sources report ~42% of booking inquiries outside 9–5 (PitchIt), peak evening calling around 7–11 PM (CallJolt) and a 9–10 AM morning ramp (Mangomint); the build guards the wider 20:00–09:00 impulse window.
- Mangomint's booking dataset puts Friday–Sunday at about 46% of massage appointments (17.65% + 16.76% + 11.69%); the build keeps a 46–50% planning band and weekend calls get immediate holds.
- No staffed desk is required; holds are deterministic and de-duplicated in the service layer.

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

## Boundaries

- The demo clock is synthetic; production callers supply real time from the request or voice context.
- No therapist-specific availability is invented; hold details remain provider-neutral until a calendar integration is configured.
- Gift-card interest creates a lead-style FAQ event, not a payment action.

## Verification

```bash
cd "/home/aj/Desktop/final ai receptionists/massage"
npm run verify
```

`npm run verify` runs syntax checks, the base suite, the specialty suite, a Wrangler dry-run and a deterministic release build. Exact results are recorded in `docs/VERIFICATION-RECORD.md`.

## References

- https://pitchit.ai/blog/spa-after-hours-weekend-booking-statistics
- https://badgerbooking.com/blog/massage-therapy-statistics
- https://mangomint.com/blog/massage-therapy-booking-statistics
- https://calljolt.com/blog/massage-therapy/massage-practice-after-hours-calls-revenue
- https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/
