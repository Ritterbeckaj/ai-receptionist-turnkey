# v1.1 release reconciliation note — 2026-11-29 reviewer hardening pass

This file is outside the five build roots. It is not packaged in any archive and does not affect the 54-file archive count. It records the final reconciliation after source review, hardening implementation, frozen documentation, verification rerun, deterministic release rebuild and integrity audit.

## Authoritative v1.1 archives

All five archives were rebuilt twice from the frozen v1.1 tree. Consecutive `npm run build:release` runs produced identical SHA256 values.

| Build | Final SHA256 | Files | Source digest |
| --- | --- | --- | --- |
| dentist | `622f18827394319215b0fc28fd9efc097938fad1cee3c5ca61d6ee6032e92d0c` | 54 | `b86511ec7ddd38c49680d9212974bec7780ed18b875bb1754bc8fbbab14d76da` |
| chiropractor | `1c02525cfd9909efe4af55e2617f2f0e710ad8ca4fd4b4fb2dc09936eeaf4d65` | 54 | `d87405c26f5be813ea9f0b61472e382b70a5b94c6e8a0e29bee38330407bcca4` |
| vet | `2722ec46287647ab7a738ef1110611840470bb0a12955df3c614562917119d41` | 54 | `f7a791240630acae73138f85170b21f8a542131e7bee0ca6ceb3de1f47d84661` |
| massage | `96c716091171e6a819466a98b36297a52dbacdb70c42b0c856f4e12f4ccfaddd` | 54 | `53f480f7a119ed8341b8e34fc6e315fab1675d73784498f672d5acd143eeb5b4` |
| medical | `9236b44436c9b3b70e1c0f4235e7f99c789b0f34b2a35a641c24781a7e9b6a99` | 54 | `a468dac145d27198375dd17fa9ef5a438fd4614f7d16bbe48e6eecc745fa8a27` |

The archive hash is authoritative only in `<build>/release/HASHES.md`, `<build>/release/manifest.json`, the parent `README.md` and `docs/FINAL-VERIFICATION.md`. No self-referential ZIP hash is stored inside a packaged `docs/VERIFICATION-RECORD.md`.

## What changed in v1.1

- Read-only subagent review of all five v1 builds produced the finding list recorded in `docs/V1.1-IMPROVEMENTS.md`.
- TDD-first changes were applied consistently to all five builds: admin fail-closed auth, Agent endpoint auth, persistent opt-outs, webhook idempotency, tenant-attributed events, queue retry/DLQ wiring, escalation delivery, constant-time signatures, generic 500s, safer webhook URLs, complete env template, hygiene fixes, deterministic self-contained release builder, demo hardening and the medical vertical correction.
- Migration `migrations/0002_v1_1.sql` was added for existing databases; `schema.sql` was updated as the manual-install source of truth; `0001_initial.sql` remains the historical v1 baseline.
- Deployment scripts and Terraform now create/configure both the primary queue and the DLQ. `cloudflare-one-click.sh` also honors the documented `DB_ID` override.
- Per-build README and verification records were rewritten for v1.1. Hook-map and specialty-design documents remain intact.
- The release builder now takes version/product from `package.json` and vertical from `wrangler.jsonc`. External Desktop copies require `RELEASE_COPY_DIRS`; none were made in this run.
- A second narrower reviewer pass (security, queue/data integrity, voice/call interaction) produced 41 findings. All actionable concrete regressions were fixed test-first, adding 13 regression checks per build; the final hashes and source digests above were regenerated after that pass.

- Four strict local audits (release/docs/hash, observability/error paths, browser surface, performance/cost) timed out at the model boundary and were completed by deterministic local inspection. Two claim-relevant findings were fixed test-first; the remaining candidates were deferred with reasons in `/tmp/opencode/v11-content-final/scoped-triage.md`.

## Freeze order

1. Source, config, tests and packaged documentation were finalized.
2. Source digests were computed with `node ../tools/source-digest.mjs .`.
3. Per-build `docs/VERIFICATION-RECORD.md` files were written with those digests.
4. `npm run verify` rebuilt every archive from the frozen tree.
5. A second `npm run build:release` reproduced identical hashes for every build.
6. Parent-level README and verification docs were reconciled to the final hashes.
7. The integrity audit and demo smoke completed with zero failures.

## Source digest method

From each build root:

```bash
node ../tools/source-digest.mjs .
```

The script collects all files except `docs/VERIFICATION-RECORD.md`, `release/`, `dist/`, `node_modules/` and `.git/`, sorts relative paths, computes a SHA256 per file, then hashes the sorted lines `<file-sha256>  <relative-path>\n` into one final SHA256.

## Verification rerun

Each build passed the same sequence with isolated specialty test ports:

```bash
# From /home/aj/Desktop/ai/v1.1
cd <build>   # dentist | chiropractor | vet | massage | medical
SPECIALTY_TEST_PORT=<8910..8914> npm run verify
```

Observed for all five: `Syntax OK: 27 ES modules checked`, config checks including `migrations/0002_v1_1.sql`, `70 / 71 / 71 / 72 / 71 checks passed`, `8 checks passed`, Wrangler dry-run success with 14 entries, and a 54-file deterministic release. Full logs are under `/tmp/opencode/v11-review-final/` in the authorized lab.

## Preserved v1 state

The v1 delivery tree `/home/aj/Desktop/ai` was not modified. Its five v1 release ZIP hashes remain:

| Build | v1 SHA256 |
| --- | --- |
| dentist | `7ae8151cf15ea658baaa74cec85e8e5dd3161e520ec39173bcf82f2281ab831a` |
| chiropractor | `d9ab6231556eb39477f38ff235b6b880310fea8ff012a1655cfcee9bf5280024` |
| vet | `cb0c99c8d6015db0620baf932abc54c1954fc546a87308eb8816a755526550b6` |
| massage | `7ead56473f9321ab2a78bc69bab15535903e41b8cb32ff22d0f07aa33883c4da` |
| medical | `3ccf128540e63bd3475d1f2aaea3ddf6ee43552cfb89388df4da185790ce61c6` |

Canonical base `/root/Desktop/ai-receptionist` also remains unchanged: source digest `380903b6408692a6ac6a3d7ea87c56719ba1172117b0bde7c80ec2b14d96b01e` and ZIP `e2fdf2db3dcccb2006491c06e1e432e5fd2dc1076bb108e506b47805d4e4a5c3`.

## External state

Gumroad product descriptions, prices, published states, cloud deployments and provider credentials were not touched. `demos/` is now regenerated from v1.1 (`node v1.1/tools/make-demos.mjs demos`); each build retains its own credential-free `npm run demo`.
