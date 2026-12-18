# Five Specialized AI Receptionists

> **Current release: v1.1** ([`v1.1/README.md`](v1.1/README.md)): hardened builds with fail-closed admin auth, persisted SMS opt-out, idempotent webhooks, tenant-attributed events, dead-letter queue and request-ID errors. The v1.0 artifacts below are kept for historical reference.

Standalone, credential-free specialty builds derived from the completed canonical stack at `/root/Desktop/ai-receptionist`. The base product was not modified. Each build keeps the same multi-tenant Worker, D1 `To`-number tenant resolution, compliance defaults, tier gates and provider-neutral job layer, and adds a narrow hook specialization plus a deterministic live demo.

| Build | Niche focus | Priority rule | Demo |
| --- | --- | --- | --- |
| `dentist/` | High-value emergency triage and new-patient bookings | `dental_emergency` → on-call handoff + same-day hold | `cd dentist && npm run demo` |
| `chiropractor/` | Recurring rescheduling and recall, 24/7 intake | `chiro_reschedule` → self-service recurring lane | `cd chiropractor && npm run demo` |
| `vet/` | Overflow and triage routing | `vet_emergency` → on-call route + safety boundary | `cd vet && npm run demo` |
| `massage/` | After-hours and weekend impulse bookings | `impulse_booking` / `after_hours_booking` → immediate hold | `cd massage && npm run demo` |
| `medical/` | Front-desk deflection, no-hold routine FAQs and requests | `clinical_escalation` → emergency boundary; FAQ/request deflection | `cd medical && npm run demo` |

## Common hook adjustment

All five builds expose the same injected decision surface:

- `decide(message, ctx)` runs in HTTP chat, Agent chat and voice turns before the base answer.
- `GET /api/specialty` publishes hook names, capacity, KPIs, rules, scenarios and references.
- `beforeCallStart`, `onCallStart`, `onTurn`, `onCallEnd`, `onInterrupt`, `afterTranscribe`, `beforeSynthesize`, `afterSynthesize` and `onStateChanged` are implemented with specialty-specific behavior.
- Calendar/CRM/email jobs from specialty rules are de-duplicated against the canonical service jobs.
- Tier gates, AI disclosure, recording consent and SMS opt-out remain enforced before any specialty answer.

See each build's `docs/HOOK-MAP.md` and `docs/SPECIALTY-DESIGN.md` for the exact audit surface.

## Verification status

Every build passed the same final sequence:

```bash
# From the repository root
cd <build>   # dentist | chiropractor | vet | massage | medical
npm run verify
```

- Syntax: `27 ES modules checked`; config OK.
- Tests: `33 checks passed` from the base suite plus `8 checks passed` from the specialty suite.
- Worker: Wrangler dry-run succeeded with all 12 dry-run entries: 6 resource bindings (`AI`, `ASSETS`, `RECEPTIONIST`, `PHONE_RECEPTIONIST`, `DB`, `SIDE_EFFECTS`) and 6 environment variables (`DEFAULT_VERTICAL`, `DEFAULT_TIER`, `MODEL_ID`, `AI_GATEWAY_ID`, `STT_MODEL`, `TTS_MODEL`).
- Release: deterministic on two consecutive builds; verification record packaged.
- Demo: fresh credential-free server, `/api/health`, `/api/specialty`, chat, voice hook trace and seeded scenarios all observed.

| Build | Release ZIP | SHA256 |
| --- | --- | --- |
| dentist | `dentist/release/ai-receptionist-dentist-1.0.0.zip` | `7ae8151cf15ea658baaa74cec85e8e5dd3161e520ec39173bcf82f2281ab831a` |
| chiropractor | `chiropractor/release/ai-receptionist-chiropractor-1.0.0.zip` | `d9ab6231556eb39477f38ff235b6b880310fea8ff012a1655cfcee9bf5280024` |
| vet | `vet/release/ai-receptionist-vet-1.0.0.zip` | `cb0c99c8d6015db0620baf932abc54c1954fc546a87308eb8816a755526550b6` |
| massage | `massage/release/ai-receptionist-massage-1.0.0.zip` | `7ead56473f9321ab2a78bc69bab15535903e41b8cb32ff22d0f07aa33883c4da` |
| medical | `medical/release/ai-receptionist-medical-1.0.0.zip` | `3ccf128540e63bd3475d1f2aaea3ddf6ee43552cfb89388df4da185790ce61c6` |

These values mirror the final `release/HASHES.md` and `release/manifest.json` files. Documentation corrections were reconciled and all five archives were rebuilt twice with identical hashes; details are in `docs/RECONCILIATION-NOTE.md`.

Canonical base source hash excluding `VERIFICATION-RECORD.md`: `380903b6408692a6ac6a3d7ea87c56719ba1172117b0bde7c80ec2b14d96b01e`.

Cloudflare hook signatures were checked against the official Agents voice and lifecycle documentation. Every niche and Cloudflare reference URL returned HTTP 200 during verification. Exact evidence is in each `docs/VERIFICATION-RECORD.md`.

## Deployment and demos

- `docs/DEPLOYMENT.md` is included in every release ZIP and covers all five builds: prerequisites, D1 queue and secret setup, one-click Cloudflare deployment, tenant rows, smoke tests, alternative platform manifests and rollback.
- `demos/` holds one runnable demo per specialty (regenerated from v1.1) plus `demos/SETUP.md`. It is credential-free and does not contact any provider. Regenerate it with `node v1.1/tools/make-demos.mjs demos`.

## Live demo endpoints

After `npm run demo`, each server exposes:

- `GET /` — specialty-labeled UI.
- `GET /api/health` — build identity and provider status.
- `GET /api/specialty` — hook map, capacity, KPIs, rules and scenarios.
- `POST /api/chat` — deterministic niche decision and back-office events.
- `POST /api/voice/connect` — simulated voice call with a five-entry hook trace.
- `POST /api/demo/seed` — all specialty scenarios replayed through the service.

No real phone, SMS, email, CRM or calendar provider credentials are used.
