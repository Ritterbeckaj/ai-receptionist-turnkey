# Verification record — Chiropractic Recurring Care Receptionist

Generated 2026-11-27 in the authorized local research environment. All commands ran from this build's root directory.

## 1. Source integrity

- Canonical base `/root/Desktop/ai-receptionist` source hash (excluding `VERIFICATION-RECORD.md`): `380903b6408692a6ac6a3d7ea87c56719ba1172117b0bde7c80ec2b14d96b01e`
- Canonical base release ZIP hash: `e2fdf2db3dcccb2006491c06e1e432e5fd2dc1076bb108e506b47805d4e4a5c3`
- This specialty is a standalone derivative; the base project and both reference repositories were not modified.

## 2. Toolchain

- Node: `v22.23.5`
- Wrangler: `4.169.0`
- Demo mode: credential-free deterministic simulation; no real phone, SMS, email, CRM or calendar calls.

## 3. Command result — `npm run verify`

```text
Syntax OK: 27 ES modules checked
Config OK: package.json, wrangler.jsonc, schema.sql, migrations/0001_initial.sql
33 checks passed
Specialty verification: Chiropractic Recurring Care Receptionist
8 checks passed
> wrangler deploy --dry-run --outdir dist
Total Upload: 3239.73 KiB / gzip: 615.84 KiB
--dry-run: exiting now.
Release archive: release/ai-receptionist-chiropractor-1.0.0.zip
```

The base suite covers 33 checks; the specialty suite covers 8 checks for hook map, scenario intents/priorities, specificity, tier gates, structured voice hooks, service injection, `GET /api/specialty` and the live demo.

## 4. Deterministic release

- Release source digest, excluding `docs/VERIFICATION-RECORD.md`, `release/`, `dist/` and `node_modules/`: `399db41ee0bedcaf029f24882e6d029165af3a5111d792579c0b6faae4a37638`
- Digest method: SHA256 over sorted lines `<file-sha256>  <relative-path>\n` for every included file. Reproduce from this build root with `node ../tools/source-digest.mjs .` (the script is in the repository root and is intentionally outside the packaged archive).
- Second consecutive `npm run build:release` matched the first build: **yes**.
- Archive: `release/ai-receptionist-chiropractor-1.0.0.zip` with 53 files, fixed mtime `2026-11-27T00:00:00.000Z`, sorted paths, `zip -X -D`.
- The authoritative ZIP SHA256 and file list are recorded outside the archive in `release/HASHES.md` and `release/manifest.json`; this packaged record intentionally contains no self-referential ZIP hash. Copies are written to `release/`, `/root/Desktop` and `/home/aj/Desktop`.

## 5. Live demo smoke

Observed from a fresh credential-free server:

| Check | Result |
| --- | --- |
| Health specialty id | `chiropractor` |
| Health mode | `credential-free-demo` |
| `/api/specialty` rules | 5 |
| `/api/specialty` scenarios | 4 |
| `/api/specialty` hooks | 10 |
| First chat scenario intent | `chiro_reschedule` / `high` |
| Chat response specialty | `chiropractor` |
| Voice hook trace | 5 entries: `onCallStart`, `afterTranscribe`, `onTurn/specialty`, `beforeSynthesize`, `onCallEnd` |
| `/api/demo/seed` scenarios | 4 |
| Static HTML title | Chiropractic Recurring Care Receptionist — Live Demo |

## 6. Cloudflare hook verification

Official documentation checked:

- `https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/` — HTTP 200. Hook table includes `beforeCallStart(connection)`, `onCallStart(connection)`, `onCallEnd(connection)`, `onInterrupt(connection)`; pipeline methods include `afterTranscribe`, `beforeSynthesize` and `onTurn(transcript, context)`; the voice-agent example confirms pipeline hooks may return modified text or `null`.
- `https://developers.cloudflare.com/agents/runtime/lifecycle/` — HTTP 200. Confirms Agent lifecycle/startup/request dispatch and durable job scheduling semantics.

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

`afterSynthesize(audio, text, connection)` and `onStateChanged(state, source)` are implemented as observable pass-through/logging surfaces; they do not bypass the official Agent/voice lifecycle.

## 7. Niche and workflow references

All specialty reference URLs returned HTTP 200 at verification time:

| Status | URL |
| --- | --- |
| `200` | https://chirocat.com/blog/how-to-reduce-no-shows-in-your-chiropractic-practice |
| `200` | https://prymepractice.com/blog/chiropractic-no-show-rate |
| `200` | https://chirospring.com/articles/reduce-patient-no-shows |
| `200` | https://www.trackstat.org/news/chiropractic-software-simplifies-appointment-scheduling/ |
| `200` | https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/ |

Cloudflare URLs were additionally checked:

| Status | URL |
| --- | --- |
| `200` | https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/ |
| `200` | https://developers.cloudflare.com/agents/runtime/lifecycle/ |

- `docs/DEPLOYMENT.md` is packaged in this archive and covers deployment for all five receptionists.

## 8. Reproduction

```bash
# From this build's root directory
npm run verify
npm run build:release
npm run demo
```

For deterministic scenario timing, the demo accepts `DEMO_NOW`; per-scenario clocks are embedded in specialty metadata for the massage time-window build.
