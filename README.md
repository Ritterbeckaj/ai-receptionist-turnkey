# Five Specialized AI Receptionists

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
cd "/home/aj/Desktop/final ai receptionists/<build>"
npm run verify
```

- Syntax: `27 ES modules checked`; config OK.
- Tests: `33 checks passed` from the base suite plus `8 checks passed` from the specialty suite.
- Worker: Wrangler dry-run succeeded with all 12 dry-run entries: 6 resource bindings (`AI`, `ASSETS`, `RECEPTIONIST`, `PHONE_RECEPTIONIST`, `DB`, `SIDE_EFFECTS`) and 6 environment variables (`DEFAULT_VERTICAL`, `DEFAULT_TIER`, `MODEL_ID`, `AI_GATEWAY_ID`, `STT_MODEL`, `TTS_MODEL`).
- Release: deterministic on two consecutive builds; verification record packaged.
- Demo: fresh credential-free server, `/api/health`, `/api/specialty`, chat, voice hook trace and seeded scenarios all observed.

| Build | Release ZIP | SHA256 |
| --- | --- | --- |
| dentist | `dentist/release/ai-receptionist-dentist-1.0.0.zip` | `c94ff749b3b9998d4e4b5217395d901e3f5879c57cdd6650ff8055f12c1261f3` |
| chiropractor | `chiropractor/release/ai-receptionist-chiropractor-1.0.0.zip` | `27a7055f002603a1fe7ab777bbb6d08f3ddf38975d23341a63569be1a0242b94` |
| vet | `vet/release/ai-receptionist-vet-1.0.0.zip` | `30fd6b9f4ad13055485bbf8e243fea68cf50cdc9fb7afc9de2577be0a4e65932` |
| massage | `massage/release/ai-receptionist-massage-1.0.0.zip` | `f519089e5efd0006021b63241ed3c3df46ebd7479235f8eaef8d6212158635da` |
| medical | `medical/release/ai-receptionist-medical-1.0.0.zip` | `13a322e3d9c405e2371fbce9169afe9660cf811eaefae8057e45245d6a134d1e` |

These values mirror the final `release/HASHES.md` and `release/manifest.json` files. Documentation corrections were reconciled and all five archives were rebuilt twice with identical hashes; details are in `docs/RECONCILIATION-NOTE.md`.

Canonical base source hash excluding `VERIFICATION-RECORD.md`: `380903b6408692a6ac6a3d7ea87c56719ba1172117b0bde7c80ec2b14d96b01e`.

Cloudflare hook signatures were checked against the official Agents voice and lifecycle documentation. Every niche and Cloudflare reference URL returned HTTP 200 during verification. Exact evidence is in each `docs/VERIFICATION-RECORD.md`.

## Live demo endpoints

After `npm run demo`, each server exposes:

- `GET /` — specialty-labeled UI.
- `GET /api/health` — build identity and provider status.
- `GET /api/specialty` — hook map, capacity, KPIs, rules and scenarios.
- `POST /api/chat` — deterministic niche decision and back-office events.
- `POST /api/voice/connect` — simulated voice call with a five-entry hook trace.
- `POST /api/demo/seed` — all specialty scenarios replayed through the service.

No real phone, SMS, email, CRM or calendar provider credentials are used.
