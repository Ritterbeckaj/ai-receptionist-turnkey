# Veterinary Overflow & Triage Receptionist

A standalone specialty build derived from the canonical completed stack at `/root/Desktop/ai-receptionist`. It keeps the same multi-tenant Worker, D1 tenant resolution, compliance defaults, tier gates and provider-neutral job layer, but changes the hook logic so the receptionist is oriented to one niche: **Overflow triage and on-call routing**.

## Niche focus

Call overflow, routine refill/vaccine FAQs, wellness exams and immediate routing of true emergencies to the on-call line.

## What changed from the base

- `src/specialty-core.mjs` adds first-match rule execution, tier-gate preservation, compliance events, handoff payloads, capacity reporting and a time-window helper. It has no `cloudflare:` imports, so Node tests exercise the real logic.
- `src/specialty.mjs` defines this build's rules, scenarios, references and hook outputs.
- `src/service.mjs`, `src/worker-core.mjs`, `src/worker.mjs` and `src/agent.mjs` inject `decide()` into HTTP chat, Agent chat and voice turns; canonical CRM/email/calendar jobs are deduplicated.
- `GET /api/specialty` exposes hook names, capacity, KPIs, rules, scenarios and references without credentials.
- `tools/demo-server.mjs` and `public/` render a deterministic, credential-free live demo driven by this build's scenarios.

## v1.1 hardening

This build includes the shared v1.1 correctness and security release:

- Admin endpoints fail closed; Agent `/state` and `/configure` require the same token guard.
- SMS opt-outs persist in D1 and suppress missed-call and callback SMS jobs.
- Webhook deliveries are idempotent across isolates; Twilio `MessageSid` and Telnyx event IDs are deduplicated.
- `events` records retain `tenant_id` and `to_number`; event IDs are unique per record.
- Queue failures retry, `SIDE_EFFECTS_DLQ` is configured, and voice jobs use the expected `kind` field.
- Emergency answers enqueue a signed escalation webhook job.
- Signature comparisons are constant-time, outbound webhooks are HTTPS-only, and 500 bodies expose only a request ID.
- `migrations/0002_v1_1.sql` is the additive upgrade for existing databases.

The complete finding-to-fix map is in `docs/V1.1-IMPROVEMENTS.md` at the repository root.

## Hook map

| Hook | Specialty behavior |
| --- | --- |
| `onRequest` | Handles Agent HTTP dispatch; `/state` and `/configure` are token-guarded in v1.1. `/state` includes specialty status alongside tenant, compliance, calendar and prompt data. |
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

## Rule map

| Rule | Intent | Priority |
| --- | --- | --- |
| `vet_emergency` | `vet_emergency` | `urgent` |
| `refill_request` | `refill_request` | `normal` |
| `vaccine_faq` | `vaccine_faq` | `normal` |
| `wellness_booking` | `wellness_booking` | `normal` |
| `hours_faq` | `hours_faq` | `normal` |

## Live demo scenarios

| Caller input | Intent | Priority | Outcome |
| --- | --- | --- | --- |
| My dog is struggling to breathe and collapsed | `vet_emergency` | `urgent` | On-call routing + safety boundary |
| Can I get a refill for my cat's medication? | `refill_request` | `normal` | Refill routed without staff call bridge |
| When is my puppy due for vaccines? | `vaccine_faq` | `normal` | FAQ answered from vertical pack |
| I'd like to book a wellness exam | `wellness_booking` | `normal` | Wellness hold created |

```bash
# From this build's root directory
npm run demo
# open http://localhost:8787
curl http://localhost:8787/api/specialty
curl -X POST http://localhost:8787/api/demo/seed -H 'content-type: application/json' -d '{}'
curl -X POST http://localhost:8787/api/voice/connect -H 'content-type: application/json' -d '{}'
```

The demo is deterministic and credential-free. It never sends real SMS, email, CRM or calendar calls.

## Capacity and capability

- Scheduling is reported as 35.6% of business-hours veterinary calls; the wellness rule captures that lane without staff intervention.
- After-hours emergencies are reported at roughly 3.5× the business-hours rate; the urgent lane answers in a 3-second target window.
- Refill and vaccine FAQs are deflected from the live queue while remaining logged as structured events.
- The on-call route is a handoff payload, not a claim that a clinician is always available; the tenant must configure that route.

| Key | Value |
| --- | --- |
| `concurrentCallsPerWorker` | Durable Object per inbound number (horizontal) |
| `emergencyAnswerTargetMs` | 3000 |
| `lanes` | ['emergency', 'triage', 'routine', 'refill'] |
| `onCallHandoff` | True |
| `overflowQueue` | True |
| `businessHoursSchedulingSharePct` | 35.6 |
| `afterHoursUrgencyMultiplier` | 3.5 |

## Boundaries

- No diagnosis is offered; the reply tells callers with breathing failure or collapse to go to the nearest emergency hospital.
- Prescription refills are logged for the pharmacy team, not approved by the agent.
- Live calendar writes require Pro tier and credentials.

## Verification

```bash
# From this build's root directory
npm run verify
npm run build:release
```

v1.1 observed results: `27 ES modules checked`, config checks including `migrations/0002_v1_1.sql`, `71 base checks passed`, `8 specialty checks passed`, Wrangler dry-run success with 14 entries (7 bindings plus 7 environment variables), and a 54-file deterministic release built twice with identical SHA256 values. Exact evidence is in `docs/VERIFICATION-RECORD.md`.

## References

- https://puppilot.co/research
- https://puppilot.co/research/veterinary-phone-line/why-pet-owners-call
- https://puppilot.co/research/veterinary-phone-line/after-hours-calls
- https://puppilot.co/resources/insights/after-hours-q4-2025
- https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/
