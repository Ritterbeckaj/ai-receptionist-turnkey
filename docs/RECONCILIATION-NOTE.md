# Final release reconciliation note — 2026-11-28

This file is outside the five build roots. It is not packaged in any archive and does not affect the required 52-file archive count. It records the final reconciliation after the documentation audit, source freeze, verification rerun, and deterministic release rebuild.

## Final authoritative archives

All five archives were rebuilt twice from the frozen tree. Consecutive `npm run build:release` runs produced identical SHA256 values.

| Build | Final SHA256 | Files | Source digest |
| --- | --- | --- | --- |
| dentist | `c94ff749b3b9998d4e4b5217395d901e3f5879c57cdd6650ff8055f12c1261f3` | 52 | `3277ac39e909c9eca7b2f8d6dafef3e884c3ad0604d931db99c39a9b9ac69619` |
| chiropractor | `27a7055f002603a1fe7ab777bbb6d08f3ddf38975d23341a63569be1a0242b94` | 52 | `50a11cbadb1c92326c758fe136fcc48fa20e0ce507314b8daf403f25ad1708c4` |
| vet | `30fd6b9f4ad13055485bbf8e243fea68cf50cdc9fb7afc9de2577be0a4e65932` | 52 | `01668d930a796e91ec4f5c78c4d2d1bc410b72ef4cc1268737d731c989fe38dd` |
| massage | `f519089e5efd0006021b63241ed3c3df46ebd7479235f8eaef8d6212158635da` | 52 | `514f02ad49c55f6e8cd8c730716439818573fe772285d7045362e26f4c60f7fa` |
| medical | `13a322e3d9c405e2371fbce9169afe9660cf811eaefae8057e45245d6a134d1e` | 52 | `3b95ca6eb8643463997b7dbe8831c20669730c5c0b606586bb6e357c913d4a0d` |

The archive hash is authoritative only in `<build>/release/HASHES.md`, `<build>/release/manifest.json`, the parent `README.md`, and the Desktop hash records. No self-referential ZIP hash is stored inside a packaged `docs/VERIFICATION-RECORD.md`.

## What changed since the earlier audit snapshot

- Parent README: corrected the old hash set and clarified the Wrangler dry-run surface as 12 entries: 6 resource bindings plus 6 environment variables.
- All five build READMEs, `docs/HOOK-MAP.md` files and `docs/SPECIALTY-DESIGN.md` files: valid two-column hook tables, added `onRequest`, distinguished `status().hooks` from the exported `scheduleDescriptor` helper, and corrected `decide()` wiring.
- All five `docs/VERIFICATION-RECORD.md` files: removed stale self-referential ZIP hashes and the `Files: 51` line, set the archive count to 52, documented the ten `status().hooks` entries, and recorded the recomputed source digest plus its reproduction command.
- Dental, chiropractic and massage claim wording was qualified against fetched sources; source metadata was not changed.
- Added repository-root `tools/source-digest.mjs` as a deterministic, reproducible digest helper outside all packaged archives.
- Build-level `.gitignore` files now exclude only `release/stage/` instead of all of `release/`, so the ZIP, `HASHES.md` and `manifest.json` are tracked while generated staging copies stay local. Node_modules symlinks are ignored.
- Rebuilt all five archives from the frozen tree and regenerated `release/HASHES.md`, `release/manifest.json`, and Desktop hash records.

## Source digest method

From each build root:

```bash
node ../tools/source-digest.mjs .
```

The script collects all files except `docs/VERIFICATION-RECORD.md`, `release/`, `dist/`, `node_modules/` and `.git/`, sorts relative paths, computes a SHA256 per file, then hashes the sorted lines `<file-sha256>  <relative-path>\n` into one final SHA256. This is recorded in each `docs/VERIFICATION-RECORD.md`.

## Verification rerun

Each build passed the same sequence with isolated specialty test ports:

```bash
cd "/home/aj/Desktop/final ai receptionists/<build>"
SPECIALTY_TEST_PORT=<8810..8814> npm run verify
```

Observed for all five: `Syntax OK: 27 ES modules checked`, `Config OK`, `33 checks passed`, `8 checks passed`, Wrangler dry-run success, and a 52-file deterministic release. Full logs are at `/tmp/opencode/receptionist-verify-<build>.log` and `/tmp/opencode/receptionist-release2-<build>.log` in the authorized lab.

## Canonical base

`/root/Desktop/ai-receptionist` was not modified. Its source digest excluding `VERIFICATION-RECORD.md` remains `380903b6408692a6ac6a3d7ea87c56719ba1172117b0bde7c80ec2b14d96b01e`, and its release ZIP remains `e2fdf2db3dcccb2006491c06e1e432e5fd2dc1076bb108e506b47805d4e4a5c3`.

## External-source caveats

All 21 unique documentation URLs returned HTTP 200. Two references still serve generic pages rather than their titled articles: Badger Booking and Pryme Practice. They remain listed because `src/specialty.mjs` lists them, but no numeric claim is attributed to them. Chiropractic, dental and massage figures in docs are now labeled as planning bands or explicitly attributed to the fetched source text.
