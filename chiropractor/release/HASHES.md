# Chiropractic Recurring Care Receptionist — Release Hash Record

- Version: 1.0.0
- Specialty: `chiropractor`
- Archive: `ai-receptionist-chiropractor-1.0.0.zip`
- SHA256: `d9ab6231556eb39477f38ff235b6b880310fea8ff012a1655cfcee9bf5280024`
- Files: 53
- Deterministic mtime: `2026-11-27T00:00:00.000Z`
- Desktop copies: `/root/Desktop/ai-receptionist-chiropractor-1.0.0.zip`, `/home/aj/Desktop/ai-receptionist-chiropractor-1.0.0.zip`

Reproduce:

```bash
# From this build's root directory
npm run build:release
sha256sum release/ai-receptionist-chiropractor-1.0.0.zip
```

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes `node_modules`, `dist`,
`release`, `.git` and any local `.dev.vars` secrets.
