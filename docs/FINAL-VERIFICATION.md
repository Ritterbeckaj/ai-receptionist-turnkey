# Final verification results — 2026-11-28

Authorized local lab. No cloud deployment, provider credential, or real phone/SMS/email/CRM/calendar call was used.

## Commands

```bash
ROOT="/home/aj/Desktop/final ai receptionists"
i=8810
for b in dentist chiropractor vet massage medical; do
  (cd "$ROOT/$b" && SPECIALTY_TEST_PORT=$i npm run verify)
  i=$((i+1))
done

for b in dentist chiropractor vet massage medical; do
  (cd "$ROOT/$b" && npm run build:release)  # second consecutive build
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
| Release files | 52 | 52 | 52 | 52 | 52 |
| Deterministic rebuild | identical | identical | identical | identical | identical |
| Demo smoke | PASS | PASS | PASS | PASS | PASS |

## Release SHA256

| Build | SHA256 |
| --- | --- |
| dentist | `c94ff749b3b9998d4e4b5217395d901e3f5879c57cdd6650ff8055f12c1261f3` |
| chiropractor | `27a7055f002603a1fe7ab777bbb6d08f3ddf38975d23341a63569be1a0242b94` |
| vet | `30fd6b9f4ad13055485bbf8e243fea68cf50cdc9fb7afc9de2577be0a4e65932` |
| massage | `f519089e5efd0006021b63241ed3c3df46ebd7479235f8eaef8d6212158635da` |
| medical | `13a322e3d9c405e2371fbce9169afe9660cf811eaefae8057e45245d6a134d1e` |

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
- Each ZIP contains exactly 52 files and its manifest file list matches the archive exactly.
- Each packaged `docs/VERIFICATION-RECORD.md` matches the filesystem copy and contains no self-referential ZIP hash.
- Canonical base `/root/Desktop/ai-receptionist` remained unchanged.
- Overall audit failures: 0.
