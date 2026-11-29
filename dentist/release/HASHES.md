# Dental Emergency & New Patient Receptionist — Release Hash Record

- Version: 1.0.0
- Specialty: `dentist`
- Archive: `ai-receptionist-dentist-1.0.0.zip`
- SHA256: `7ae8151cf15ea658baaa74cec85e8e5dd3161e520ec39173bcf82f2281ab831a`
- Files: 53
- Deterministic mtime: `2026-11-27T00:00:00.000Z`
- Desktop copies: `/root/Desktop/ai-receptionist-dentist-1.0.0.zip`, `/home/aj/Desktop/ai-receptionist-dentist-1.0.0.zip`

Reproduce:

```bash
# From this build's root directory
npm run build:release
sha256sum release/ai-receptionist-dentist-1.0.0.zip
```

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes `node_modules`, `dist`,
`release`, `.git` and any local `.dev.vars` secrets.
