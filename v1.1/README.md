# Five Specialized AI Receptionists — v1.1

Version 1.1.0 is a hardening and correctness release derived from the completed v1 stack at `/root/Desktop/ai-receptionist`. The canonical base and all v1 artifacts under `/home/aj/Desktop/ai` remain unchanged. This directory contains five standalone specialty builds, their deterministic release archives, and reproducible verification records.

No real deployment, provider credential, phone call, SMS, email, CRM or calendar action is performed by any verification or demo command here.

| Build | Niche focus | Priority rule | Default vertical |
| --- | --- | --- | --- |
| `dentist/` | Emergency triage and new-patient booking | `dental_emergency` → on-call handoff + same-day hold | `dental` |
| `chiropractor/` | Recurring rescheduling and recall, 24/7 intake | `chiro_reschedule` → self-service recurring lane | `chiropractic` |
| `vet/` | Overflow and triage routing | `vet_emergency` → on-call route + safety boundary | `veterinary` |
| `massage/` | After-hours and weekend impulse bookings | `impulse_booking` / `after_hours_booking` → immediate hold | `massage` |
| `medical/` | Front-desk deflection, no-hold routine FAQs and requests | `clinical_escalation` → emergency boundary; FAQ/request deflection | `medical` |

## What v1.1 changes

- Admin routes fail closed: `ADMIN_TOKEN` is required unless an explicit lab flag is set. Agent `/state` and `/configure` use the same guard.
- SMS opt-outs are persisted to D1 and consulted before missed-call replies and callback SMS jobs.
- Webhook deliveries are idempotent across isolates through `webhook_deliveries` in D1.
- Event records preserve `tenant_id` and `to_number`; generated event IDs are unique per record.
- Queue consumers retry failed side effects (`ok:false`), add `max_retries` and a dead-letter queue, and normalize voice `kind` fields.
- Emergency answers now enqueue a signed escalation webhook job; `ESCALATION_WEBHOOK_URL` is no longer unused.
- Webhook signature comparisons are constant-time; 500 responses carry a request ID and no exception detail.
- Outbound webhook URLs are restricted to public HTTPS destinations.
- `.dev.vars.example` declares every non-binding environment variable read by source; `.gitignore` excludes `.wrangler/` and generated release files.
- The release builder is self-contained, parameterized from `package.json` and `wrangler.jsonc`, and no longer writes outside `v1.1/` by default.
- The demo server fixes the traversal guard, returns 404 for missing assets, uses a current clock, derives its opt-out note from actual turns, and applies specialty preselection after the vertical options are rendered.
- The medical build now ships a real `medical` vertical and Northstar Medical Clinic copy instead of the v1 wellness placeholder.
- A second, narrower reviewer pass hardened live-side-effect authorization, webhook-token handling, D1 failure propagation, atomic dedupe, Queue terminal handling, signed escalation delivery, spoken disclosure/consent, `voice_247` and telephony-TTS gates, tenant-scoped voice upgrades, voice job/escalation forwarding, demo scenario timing, timezone-aware massage windows, and deterministic demo teardown.
- The base suite grew from 46 to 59 checks in the earlier reviewer pass; a strict specialty-content audit then added build-specific regressions (dentist 65, chiropractor 64, vet 66, massage 65, medical 65); the adversarial sweep added dispatch-time opt-out, D1 opt-out fail-closed and call-end consent regressions (68/69/69/70/69); and four strict-scope audits added post-render vertical selection and model token/time budget regressions, producing final totals of dentist 70, chiropractor 71, vet 71, massage 72 and medical 71 checks. Every regression check runs in its own build.

Full finding-to-fix mapping and source-driven references are in `docs/V1.1-IMPROVEMENTS.md`.

## Verification status

Run from this directory:

```bash
i=8910
for b in dentist chiropractor vet massage medical; do
  (cd "$b" && SPECIALTY_TEST_PORT=$i npm run verify)
  i=$((i+1))
done

for b in dentist chiropractor vet massage medical; do
  (cd "$b" && npm run build:release)  # second consecutive build
done
```

Observed for every build:

- Syntax: `27 ES modules checked`; config includes `migrations/0002_v1_1.sql`.
- Base suite: `70` / `71` / `71` / `72` / `71` checks passed (dentist / chiropractor / vet / massage / medical).
- Specialty suite: `8 checks passed`.
- Wrangler dry-run: success with 14 entries — 7 bindings (`RECEPTIONIST`, `PHONE_RECEPTIONIST`, `SIDE_EFFECTS`, `SIDE_EFFECTS_DLQ`, `DB`, `AI`, `ASSETS`) and 7 environment variables.
- Release: 54 files, two consecutive identical SHA256 values.
- Demo smoke: credential-free health, specialty metadata, chat intent, voice hook trace, seeded scenarios, 404 fallback and path traversal denial all pass.

| Build | Release ZIP | SHA256 |
| --- | --- | --- |
| dentist | `dentist/release/ai-receptionist-dentist-1.1.0.zip` | `622f18827394319215b0fc28fd9efc097938fad1cee3c5ca61d6ee6032e92d0c` |
| chiropractor | `chiropractor/release/ai-receptionist-chiropractor-1.1.0.zip` | `1c02525cfd9909efe4af55e2617f2f0e710ad8ca4fd4b4fb2dc09936eeaf4d65` |
| vet | `vet/release/ai-receptionist-vet-1.1.0.zip` | `2722ec46287647ab7a738ef1110611840470bb0a12955df3c614562917119d41` |
| massage | `massage/release/ai-receptionist-massage-1.1.0.zip` | `96c716091171e6a819466a98b36297a52dbacdb70c42b0c856f4e12f4ccfaddd` |
| medical | `medical/release/ai-receptionist-medical-1.1.0.zip` | `9236b44436c9b3b70e1c0f4235e7f99c789b0f34b2a35a641c24781a7e9b6a99` |

Authoritative hashes are also in each build's `release/HASHES.md` and `release/manifest.json`. The parent-level final results are in `docs/FINAL-VERIFICATION.md` and `docs/RECONCILIATION-NOTE.md`.

## Preserved v1 state

The v1 hashes documented in `/home/aj/Desktop/ai/docs/FINAL-VERIFICATION.md` are intentionally not changed by this work:

| Build | v1 SHA256 |
| --- | --- |
| dentist | `7ae8151cf15ea658baaa74cec85e8e5dd3161e520ec39173bcf82f2281ab831a` |
| chiropractor | `d9ab6231556eb39477f38ff235b6b880310fea8ff012a1655cfcee9bf5280024` |
| vet | `cb0c99c8d6015db0620baf932abc54c1954fc546a87308eb8816a755526550b6` |
| massage | `7ead56473f9321ab2a78bc69bab15535903e41b8cb32ff22d0f07aa33883c4da` |
| medical | `3ccf128540e63bd3475d1f2aaea3ddf6ee43552cfb89388df4da185790ce61c6` |

## Documentation and demos

- `docs/DEPLOYMENT.md` is packaged in each ZIP and covers all five builds, including v1.1 migration and queue steps.
- Each build retains its `README.md`, `docs/HOOK-MAP.md`, `docs/SPECIALTY-DESIGN.md` and `docs/VERIFICATION-RECORD.md`.
- `demos/` is regenerated from v1.1 with `node v1.1/tools/make-demos.mjs demos`; each build also has a local credential-free `npm run demo`.
- Gumroad products and cloud deployments were not modified.
