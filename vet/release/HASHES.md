# Veterinary Overflow & Triage Receptionist — Release Hash Record

- Version: 1.0.0
- Specialty: `vet`
- Archive: `ai-receptionist-vet-1.0.0.zip`
- SHA256: `30fd6b9f4ad13055485bbf8e243fea68cf50cdc9fb7afc9de2577be0a4e65932`
- Files: 52
- Deterministic mtime: `2026-11-27T00:00:00.000Z`
- Desktop copies: `/root/Desktop/ai-receptionist-vet-1.0.0.zip`, `/home/aj/Desktop/ai-receptionist-vet-1.0.0.zip`

Reproduce:

```bash
cd "/home/aj/Desktop/final ai receptionists/vet"
npm run build:release
sha256sum release/ai-receptionist-vet-1.0.0.zip
```

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes `node_modules`, `dist`,
`release`, `.git` and any local `.dev.vars` secrets.
