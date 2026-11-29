# Final verification results — 2026-11-28

Authorized local lab. No cloud deployment, provider credential, or real phone/SMS/email/CRM/calendar call was used.

## Commands

```bash
# From the repository root
i=8810
for b in dentist chiropractor vet massage medical; do
  (cd "$b" && SPECIALTY_TEST_PORT=$i npm run verify)
  i=$((i+1))
done

for b in dentist chiropractor vet massage medical; do
  (cd "$b" && npm run build:release)  # second consecutive build
done

python3 /tmp/opencode/receptionist-final-audit.py
python3 /tmp/opencode/demo-smoke.py
```

`/tmp/opencode/receptionist-final-audit.py` and `/tmp/opencode/demo-smoke.py` are lab-side harnesses. The equivalent in-repo checks are documented in each build's `docs/VERIFICATION-RECORD.md` and in `docs/RECONCILIATION-NOTE.md`.

## Results

| Check | dentist | chiropractor | vet | massage | medical |
| --- | --- | --- | --- | --- | --- |
| Syntax | 27 modules | 27 modules | 27 modules | 27 modules | 27 modules |
| Config | OK | OK | OK | OK | OK |
| Base tests | 33 passed | 33 passed | 33 passed | 33 passed | 33 passed |
| Specialty tests | 8 passed | 8 passed | 8 passed | 8 passed | 8 passed |
| Wrangler dry-run | 12 entries | 12 entries | 12 entries | 12 entries | 12 entries |
| Release files | 53 | 53 | 53 | 53 | 53 |
| Deterministic rebuild | identical | identical | identical | identical | identical |
| Demo smoke | PASS | PASS | PASS | PASS | PASS |

## Release SHA256

| Build | SHA256 |
| --- | --- |
| dentist | `7ae8151cf15ea658baaa74cec85e8e5dd3161e520ec39173bcf82f2281ab831a` |
| chiropractor | `d9ab6231556eb39477f38ff235b6b880310fea8ff012a1655cfcee9bf5280024` |
| vet | `cb0c99c8d6015db0620baf932abc54c1954fc546a87308eb8816a755526550b6` |
| massage | `7ead56473f9321ab2a78bc69bab15535903e41b8cb32ff22d0f07aa33883c4da` |
| medical | `3ccf128540e63bd3475d1f2aaea3ddf6ee43552cfb89388df4da185790ce61c6` |

## Demo scenario intents

| Build | First intent | Priority | Hook trace |
| --- | --- | --- | --- |
| dentist | `dental_emergency` | `urgent` | 5 entries |
| chiropractor | `chiro_reschedule` | `high` | 5 entries |
| vet | `vet_emergency` | `urgent` | 5 entries |
| massage | `impulse_booking` | `high` | 5 entries |
| medical | `medical_hours` | `normal` | 5 entries |

The five-entry hook trace is `onCallStart`, `afterTranscribe`, `onTurn/specialty`, `beforeSynthesize`, `onCallEnd`. Seeded scenario counts were 3, 4, 4, 4 and 5 respectively.

## Integrity audit

- `release/HASHES.md`, `release/manifest.json`, the ZIP bytes, and both Desktop copies agree for all five builds.
- Each ZIP contains exactly 53 files and its manifest file list matches the archive exactly.
- Each packaged `docs/VERIFICATION-RECORD.md` matches the filesystem copy and contains no self-referential ZIP hash.
- Canonical base `/root/Desktop/ai-receptionist` remained unchanged.
- Overall audit failures: 0.
