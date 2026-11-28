# Chiropractic Recurring Care Receptionist — Release Hash Record

- Version: 1.0.0
- Specialty: `chiropractor`
- Archive: `ai-receptionist-chiropractor-1.0.0.zip`
- SHA256: `27a7055f002603a1fe7ab777bbb6d08f3ddf38975d23341a63569be1a0242b94`
- Files: 52
- Deterministic mtime: `2026-11-27T00:00:00.000Z`
- Desktop copies: `/root/Desktop/ai-receptionist-chiropractor-1.0.0.zip`, `/home/aj/Desktop/ai-receptionist-chiropractor-1.0.0.zip`

Reproduce:

```bash
cd "/home/aj/Desktop/final ai receptionists/chiropractor"
npm run build:release
sha256sum release/ai-receptionist-chiropractor-1.0.0.zip
```

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes `node_modules`, `dist`,
`release`, `.git` and any local `.dev.vars` secrets.
