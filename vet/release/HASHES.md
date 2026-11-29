# Veterinary Overflow & Triage Receptionist — Release Hash Record

- Version: 1.0.0
- Specialty: `vet`
- Archive: `ai-receptionist-vet-1.0.0.zip`
- SHA256: `cb0c99c8d6015db0620baf932abc54c1954fc546a87308eb8816a755526550b6`
- Files: 53
- Deterministic mtime: `2026-11-27T00:00:00.000Z`
- Desktop copies: `/root/Desktop/ai-receptionist-vet-1.0.0.zip`, `/home/aj/Desktop/ai-receptionist-vet-1.0.0.zip`

Reproduce:

```bash
# From this build's root directory
npm run build:release
sha256sum release/ai-receptionist-vet-1.0.0.zip
```

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes `node_modules`, `dist`,
`release`, `.git` and any local `.dev.vars` secrets.
