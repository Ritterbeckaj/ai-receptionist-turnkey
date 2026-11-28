# Massage After-Hours Booking Receptionist — Release Hash Record

- Version: 1.0.0
- Specialty: `massage`
- Archive: `ai-receptionist-massage-1.0.0.zip`
- SHA256: `f519089e5efd0006021b63241ed3c3df46ebd7479235f8eaef8d6212158635da`
- Files: 52
- Deterministic mtime: `2026-11-27T00:00:00.000Z`
- Desktop copies: `/root/Desktop/ai-receptionist-massage-1.0.0.zip`, `/home/aj/Desktop/ai-receptionist-massage-1.0.0.zip`

Reproduce:

```bash
cd "/home/aj/Desktop/final ai receptionists/massage"
npm run build:release
sha256sum release/ai-receptionist-massage-1.0.0.zip
```

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes `node_modules`, `dist`,
`release`, `.git` and any local `.dev.vars` secrets.
