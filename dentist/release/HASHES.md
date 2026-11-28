# Dental Emergency & New Patient Receptionist — Release Hash Record

- Version: 1.0.0
- Specialty: `dentist`
- Archive: `ai-receptionist-dentist-1.0.0.zip`
- SHA256: `c94ff749b3b9998d4e4b5217395d901e3f5879c57cdd6650ff8055f12c1261f3`
- Files: 52
- Deterministic mtime: `2026-11-27T00:00:00.000Z`
- Desktop copies: `/root/Desktop/ai-receptionist-dentist-1.0.0.zip`, `/home/aj/Desktop/ai-receptionist-dentist-1.0.0.zip`

Reproduce:

```bash
cd "/home/aj/Desktop/final ai receptionists/dentist"
npm run build:release
sha256sum release/ai-receptionist-dentist-1.0.0.zip
```

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes `node_modules`, `dist`,
`release`, `.git` and any local `.dev.vars` secrets.
