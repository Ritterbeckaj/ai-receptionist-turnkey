# Medical Front-Desk Deflection Receptionist — Release Hash Record

- Version: 1.0.0
- Specialty: `medical`
- Archive: `ai-receptionist-medical-1.0.0.zip`
- SHA256: `3ccf128540e63bd3475d1f2aaea3ddf6ee43552cfb89388df4da185790ce61c6`
- Files: 53
- Deterministic mtime: `2026-11-27T00:00:00.000Z`
- Desktop copies: `/root/Desktop/ai-receptionist-medical-1.0.0.zip`, `/home/aj/Desktop/ai-receptionist-medical-1.0.0.zip`

Reproduce:

```bash
# From this build's root directory
npm run build:release
sha256sum release/ai-receptionist-medical-1.0.0.zip
```

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes `node_modules`, `dist`,
`release`, `.git` and any local `.dev.vars` secrets.
