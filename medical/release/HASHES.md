# Medical Front-Desk Deflection Receptionist — Release Hash Record

- Version: 1.0.0
- Specialty: `medical`
- Archive: `ai-receptionist-medical-1.0.0.zip`
- SHA256: `13a322e3d9c405e2371fbce9169afe9660cf811eaefae8057e45245d6a134d1e`
- Files: 52
- Deterministic mtime: `2026-11-27T00:00:00.000Z`
- Desktop copies: `/root/Desktop/ai-receptionist-medical-1.0.0.zip`, `/home/aj/Desktop/ai-receptionist-medical-1.0.0.zip`

Reproduce:

```bash
cd "/home/aj/Desktop/final ai receptionists/medical"
npm run build:release
sha256sum release/ai-receptionist-medical-1.0.0.zip
```

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes `node_modules`, `dist`,
`release`, `.git` and any local `.dev.vars` secrets.
