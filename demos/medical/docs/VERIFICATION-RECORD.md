# Verification record — Medical Front-Desk Deflection Receptionist

Generated 2026-11-29 in the authorized local research environment after the reviewer hardening, specialty-content, adversarial-sweep and strict-scope audit passes. This is the v1.1.0 verification record. All commands ran from this build's root directory unless stated otherwise. No cloud deployment, provider credential, or real phone/SMS/email/CRM/calendar call was used.

## 1. Source integrity

- Canonical base `/root/Desktop/ai-receptionist` source digest excluding `VERIFICATION-RECORD.md`: `380903b6408692a6ac6a3d7ea87c56719ba1172117b0bde7c80ec2b14d96b01e`.
- Canonical base release ZIP SHA256: `e2fdf2db3dcccb2006491c06e1e432e5fd2dc1076bb108e506b47805d4e4a5c3`.
- Preserved v1 release SHA256 for this build: `3ccf128540e63bd3475d1f2aaea3ddf6ee43552cfb89388df4da185790ce61c6`.
- This v1.1 build is a standalone derivative in `/home/aj/Desktop/ai/v1.1`; neither the canonical base nor the v1 delivery tree was modified.

## 2. Toolchain

- Node: `v22.23.5`
- Wrangler: `4.169.0`
- Demo mode: credential-free deterministic simulation with a clock derived from the current date unless `DEMO_NOW` is supplied.

## 3. Command result — `npm run verify`

```text
Syntax OK: 27 ES modules checked
Config OK: package.json, wrangler.jsonc, schema.sql, migrations/0001_initial.sql, migrations/0002_v1_1.sql
71 checks passed
Specialty verification: Verification record — Medical Front-Desk Deflection Receptionist
8 checks passed
> wrangler deploy --dry-run --outdir dist
--dry-run: exiting now.
Release archive: release/ai-receptionist-medical-1.1.0.zip
Files: 54
```

The base suite now includes the original v1.1 hardening checks, 13 reviewer regression checks, 5–7 specialty-content regressions, 4 adversarial-sweep regressions and 2 scoped-surface regressions: live-side-effect authorization, header-only webhook tokens, constant-time comparison, D1 write-failure signaling, atomic webhook dedupe, signed escalation delivery, spoken recording consent, voice opt-out wording, timezone-aware windows, exhausted-queue handling, voice disclosure/consent/tier/job forwarding, provider-neutral telephony authorization, and deployment-template hygiene. The content, adversarial and scoped passes add tier-gate safety preservation, red-flag boundaries, FAQ accuracy, verified script claims, neutral static prompts, effective post-render vertical selection, dispatch-time opt-out, call-end consent filtering and explicit model token/time budgets. The specialty suite still covers 8 hook/scenario/service/demo checks.

Wrangler dry-run reports 13 entries: 7 bindings (`RECEPTIONIST`, `PHONE_RECEPTIONIST`, `SIDE_EFFECTS`, `SIDE_EFFECTS_DLQ`, `DB`, `AI`, `ASSETS`) and 6 environment variables (`DEFAULT_VERTICAL`, `DEFAULT_TIER`, `MODEL_ID`, `AI_GATEWAY_ID`, `STT_MODEL`, `TTS_MODEL`).

## 4. Deterministic release

- Release source digest, excluding `docs/VERIFICATION-RECORD.md`, `release/`, `dist/`, `node_modules/` and `.git/`: `a468dac145d27198375dd17fa9ef5a438fd4614f7d16bbe48e6eecc745fa8a27`.
- Digest method: SHA256 over sorted lines `<file-sha256>  <relative-path>\n` for every included file. Reproduce from this build root with `node ../tools/source-digest.mjs .`.
- Two consecutive `npm run build:release` runs produced identical SHA256 values: **yes**.
- Archive: `release/ai-receptionist-medical-1.1.0.zip` with 54 files, fixed mtime `2026-11-28T00:00:00.000Z`, sorted paths and `zip -X -D`.
- The builder reads version and product from `package.json` and the vertical from `wrangler.jsonc`. External Desktop copies are not made unless `RELEASE_COPY_DIRS` is provided.
- The authoritative ZIP SHA256 and file list are recorded outside the archive in `release/HASHES.md` and `release/manifest.json`; this packaged record intentionally contains no self-referential ZIP hash.

## 5. Live demo smoke

Observed from a fresh credential-free server without a `DEMO_NOW` override:

| Check | Result |
| --- | --- |
| Health version | `1.1.0` |
| Health specialty id | `medical` |
| Health mode | `credential-free-demo` |
| `/api/specialty` hooks | 10 |
| `/api/specialty` rules | 5 |
| `/api/specialty` scenarios | 5 |
| First chat scenario intent | `medical_hours` / `normal` |
| Chat response specialty | `medical` |
| Voice hook trace | 5 entries: `onCallStart`, `afterTranscribe`, `onTurn/specialty`, `beforeSynthesize`, `onCallEnd` |
| `/api/demo/seed` scenarios | 5 |
| Missing asset `/missing.js` | HTTP 404 |
| Encoded traversal `/%2e%2e%2fetc%2fpasswd` | HTTP 403 `forbidden` |

## 6. Cloudflare hook verification

Official documentation checked during source review:

- `https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/` — HTTP 200. Hook table includes `beforeCallStart(connection)`, `onCallStart(connection)`, `onCallEnd(connection)`, `onInterrupt(connection)`; pipeline methods include `afterTranscribe`, `beforeSynthesize` and `onTurn(transcript, context)`.
- `https://developers.cloudflare.com/agents/runtime/lifecycle/` — HTTP 200. Confirms Agent lifecycle/startup/request dispatch and durable scheduling semantics.

Hooks exposed by this build:

- `onRequest`
- `onStateChanged`
- `beforeCallStart`
- `onCallStart`
- `onTurn`
- `onCallEnd`
- `onInterrupt`
- `afterTranscribe`
- `beforeSynthesize`
- `afterSynthesize`

The ten entries above are exactly `status().hooks`; `scheduleDescriptor` is an exported specialty helper from `src/specialty.mjs`, not a `status().hooks` entry.

`afterSynthesize(audio, text, connection)` and `onStateChanged(state, source)` remain observable pass-through/logging surfaces; they do not bypass the official Agent/voice lifecycle.

## 7. Niche and workflow references

The specialty and Cloudflare URLs used by this build were checked during verification:

- `https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/`
- `https://developers.cloudflare.com/agents/runtime/lifecycle/`
- `https://www.mgma.com/mgma-stats/how-s-it-going-at-your-medical-practice-s-front-desk-`
- `https://medphone.ai/blog/medical-office-hold-times/`
- `https://www.healthtalkai.com/healthcare-front-desk-burnout-the-hidden-cost-practices-cant-afford-to-ignore/`
- `https://info.pmimd.com/blog/the-front-desk-first-impression-tips-for-improving-the-patient-experience`

`docs/DEPLOYMENT.md` is packaged in this archive and now covers the v1.1 D1 migration, primary queue and DLQ setup, admin fail-closed behavior and escalation secrets.

## 8. Reproduction

```bash
# From this build's root directory
npm run verify
npm run build:release
npm run demo
node ../tools/source-digest.mjs .
```

For deterministic scenario timing, the demo accepts `DEMO_NOW`; per-scenario clocks are embedded in specialty metadata where needed.
