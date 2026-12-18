# Final verification results — v1.1.0, 2026-11-29 reviewer hardening pass

Authorized local lab. No cloud deployment, provider credential, or real phone/SMS/email/CRM/calendar call was used. All archives are self-contained under `/home/aj/Desktop/ai/v1.1`; no Desktop copies were written.

## Commands

```bash
# From /home/aj/Desktop/ai/v1.1
i=8910
for b in dentist chiropractor vet massage medical; do
  (cd "$b" && SPECIALTY_TEST_PORT=$i npm run verify)
  i=$((i+1))
done

for b in dentist chiropractor vet massage medical; do
  (cd "$b" && npm run build:release)  # second consecutive build
done

python3 /tmp/opencode/v11-review-demo-smoke.py
python3 /tmp/opencode/v11-final-audit.py
python3 - <<'PY'
# Migration chain and schema.sql applied to fresh temporary SQLite databases
# for each build; both must yield events.tenant_id, events.to_number,
# opt_outs and webhook_deliveries.
PY
```

Lab-side logs for the reviewer hardening pass are preserved at `/tmp/opencode/v11-review-final/verify-<build>.log`, `/tmp/opencode/v11-review-final/release2-<build>.log`, `/tmp/opencode/v11-review-final/demo-smoke.log` and `/tmp/opencode/v11-review-final/audit.log`.

## Results

The reviewer hardening pass added 13 base-suite checks in every build (46 → 59). A later strict specialty-content audit added build-specific checks (dentist 65, chiropractor 64, vet 66, massage 65, medical 65). A final adversarial sweep added dispatch-time opt-out, D1 opt-out fail-closed and call-end consent regressions. Four subsequent strict-scope audits added post-render vertical selection and explicit model token/time budget regressions, producing final base totals of 70 / 71 / 71 / 72 / 71. The 8 specialty checks are unchanged. Demo smoke now also asserts spoken AI disclosure, recording-consent language, forwarded voice jobs and an ISO scenario timestamp.

| Check | dentist | chiropractor | vet | massage | medical |
| --- | --- | --- | --- | --- | --- |
| Syntax | 27 modules | 27 modules | 27 modules | 27 modules | 27 modules |
| Config | OK, includes `0002_v1_1.sql` | OK | OK | OK | OK |
| Base tests | 70 passed | 71 passed | 71 passed | 72 passed | 71 passed |
| Specialty tests | 8 passed | 8 passed | 8 passed | 8 passed | 8 passed |
| Wrangler dry-run | 14 entries | 14 entries | 14 entries | 14 entries | 14 entries |
| Release files | 54 | 54 | 54 | 54 | 54 |
| Deterministic rebuild | identical | identical | identical | identical | identical |
| Demo smoke | PASS | PASS | PASS | PASS | PASS |
| Integrity audit failure | 0 | 0 | 0 | 0 | 0 |

Wrangler dry-run reports 7 bindings (`RECEPTIONIST`, `PHONE_RECEPTIONIST`, `SIDE_EFFECTS`, `SIDE_EFFECTS_DLQ`, `DB`, `AI`, `ASSETS`) and 7 environment variables (`DEFAULT_VERTICAL`, `DEFAULT_TIER`, `MODEL_ID`, `AI_GATEWAY_ID`, `STT_MODEL`, `TTS_MODEL`, `QUEUE_MAX_RETRIES`).

## Final v1.1 SHA256

| Build | SHA256 | Source digest |
| --- | --- | --- |
| dentist | `622f18827394319215b0fc28fd9efc097938fad1cee3c5ca61d6ee6032e92d0c` | `b86511ec7ddd38c49680d9212974bec7780ed18b875bb1754bc8fbbab14d76da` |
| chiropractor | `1c02525cfd9909efe4af55e2617f2f0e710ad8ca4fd4b4fb2dc09936eeaf4d65` | `d87405c26f5be813ea9f0b61472e382b70a5b94c6e8a0e29bee38330407bcca4` |
| vet | `2722ec46287647ab7a738ef1110611840470bb0a12955df3c614562917119d41` | `f7a791240630acae73138f85170b21f8a542131e7bee0ca6ceb3de1f47d84661` |
| massage | `96c716091171e6a819466a98b36297a52dbacdb70c42b0c856f4e12f4ccfaddd` | `53f480f7a119ed8341b8e34fc6e315fab1675d73784498f672d5acd143eeb5b4` |
| medical | `9236b44436c9b3b70e1c0f4235e7f99c789b0f34b2a35a641c24781a7e9b6a99` | `a468dac145d27198375dd17fa9ef5a438fd4614f7d16bbe48e6eecc745fa8a27` |

Source digest method: from each build root, `node ../tools/source-digest.mjs .`; it excludes `docs/VERIFICATION-RECORD.md`, `release/`, `dist/`, `node_modules/` and `.git/`.

## Demo scenario results

| Build | First intent | Priority | Scenario count | Hook trace | Missing asset | Traversal |
| --- | --- | --- | --- | --- | --- | --- |
| dentist | `dental_emergency` | `urgent` | 3 | 5 entries | 404 | 403 |
| chiropractor | `chiro_red_flag` | `urgent` | 5 | 5 entries | 404 | 403 |
| vet | `vet_emergency` | `urgent` | 4 | 5 entries | 404 | 403 |
| massage | `massage_red_flag` | `urgent` | 5 | 5 entries | 404 | 403 |
| medical | `medical_hours` | `normal` | 5 | 5 entries | 404 | 403 |

The five-entry hook trace is `onCallStart`, `afterTranscribe`, `onTurn/specialty`, `beforeSynthesize`, `onCallEnd`. Every `/api/health` response reported version `1.1.0` and mode `credential-free-demo`.

## Integrity audit

- Each ZIP contains exactly 54 files and the manifest file list matches the archive exactly.
- `release/HASHES.md`, `release/manifest.json` and ZIP bytes agree for all five builds.
- Each packaged `docs/VERIFICATION-RECORD.md` matches the filesystem copy and contains no self-referential ZIP hash.
- No `.dev.vars`, `dist/` output or `release/manifest.json` is packaged.
- `migrations/0002_v1_1.sql`, `docs/DEPLOYMENT.md`, `.dev.vars.example` and `tools/build-release.mjs` are packaged.
- Applying `0001_initial.sql` followed by `0002_v1_1.sql`, or applying `schema.sql` alone, to a fresh SQLite database both produce `events.tenant_id`, `events.to_number`, `opt_outs` and `webhook_deliveries` for all five builds.
- `tools/configure-deployment.mjs --queue ... --dlq ...` updates both producers, both consumers and `dead_letter_queue` correctly on a temporary copy of `wrangler.jsonc`.
- No `ai-receptionist-*-1.1.0.zip` was written to `/home/aj/Desktop` or `/root/Desktop`.
- The preserved v1 release ZIPs, canonical base source digest and canonical base ZIP hash are unchanged.
- Overall audit failures: 0.
