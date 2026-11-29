# Final release reconciliation note — 2026-11-28

This file is outside the five build roots. It is not packaged in any archive and does not affect the required 53-file archive count. It records the final reconciliation after the documentation audit, source freeze, verification rerun, and deterministic release rebuild.

## Final authoritative archives

All five archives were rebuilt twice from the frozen tree. Consecutive `npm run build:release` runs produced identical SHA256 values.

| Build | Final SHA256 | Files | Source digest |
| --- | --- | --- | --- |
| dentist | `7ae8151cf15ea658baaa74cec85e8e5dd3161e520ec39173bcf82f2281ab831a` | 53 | `b0d4e2014af536a6c965a47c262616a18558c86b96ecb2a7f0db7338427b4e9b` |
| chiropractor | `d9ab6231556eb39477f38ff235b6b880310fea8ff012a1655cfcee9bf5280024` | 53 | `399db41ee0bedcaf029f24882e6d029165af3a5111d792579c0b6faae4a37638` |
| vet | `cb0c99c8d6015db0620baf932abc54c1954fc546a87308eb8816a755526550b6` | 53 | `2d9c3015c73bb403154407efec85ca60db9bc38cc6cac3584b9704be51fe7918` |
| massage | `7ead56473f9321ab2a78bc69bab15535903e41b8cb32ff22d0f07aa33883c4da` | 53 | `0a2942d10a72ef3e9fc350e946c89ee2e633925469c700102e1faa1203dfe508` |
| medical | `3ccf128540e63bd3475d1f2aaea3ddf6ee43552cfb89388df4da185790ce61c6` | 53 | `883ddfad5b9bd9b656dfb1f275c88ccb5328903211945834492a5e14f77eb9ff` |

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
# From the repository root
cd <build>   # dentist | chiropractor | vet | massage | medical
SPECIALTY_TEST_PORT=<8810..8814> npm run verify
```

Observed for all five: `Syntax OK: 27 ES modules checked`, `Config OK`, `33 checks passed`, `8 checks passed`, Wrangler dry-run success, and a 53-file deterministic release. Full logs are at `/tmp/opencode/receptionist-verify-<build>.log` and `/tmp/opencode/receptionist-release2-<build>.log` in the authorized lab.

## Canonical base

`/root/Desktop/ai-receptionist` was not modified. Its source digest excluding `VERIFICATION-RECORD.md` remains `380903b6408692a6ac6a3d7ea87c56719ba1172117b0bde7c80ec2b14d96b01e`, and its release ZIP remains `e2fdf2db3dcccb2006491c06e1e432e5fd2dc1076bb108e506b47805d4e4a5c3`.

## External-source caveats

All 21 unique documentation URLs returned HTTP 200. Two references still serve generic pages rather than their titled articles: Badger Booking and Pryme Practice. They remain listed because `src/specialty.mjs` lists them, but no numeric claim is attributed to them. Chiropractic, dental and massage figures in docs are now labeled as planning bands or explicitly attributed to the fetched source text.

## Documentation portability and deployment guide (2026-11-29)

- Removed the machine-specific `cd "/home/aj/Desktop/final ai receptionists/<build>"` instructions from all five build READMEs, verification records and release-hash templates. Reproduction commands now say "from this build's root directory" or "from the repository root".
- Added `docs/DEPLOYMENT.md` to the repository and to every release ZIP. It covers all five receptionists in one guide: build matrix, prerequisites, D1/queue/secret setup, one-click Cloudflare deployment, tenant rows, smoke tests, alternative platform manifests and rollback.
- Rebuilt all five archives twice from the updated tree. Each now contains 53 files, and the two consecutive builds produced identical SHA256 values. `release/HASHES.md`, `release/manifest.json`, the parent README and this note were reconciled to the final hashes and source digests.
- A locally generated `demos/` directory holds one credential-free demo per specialty plus `demos/SETUP.md`; it is outside the release archives.
