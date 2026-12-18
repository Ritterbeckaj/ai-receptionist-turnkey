# ai-receptionist-medical — Release Hash Record

- Version: 1.1.0
- Vertical: `medical`
- Archive: `ai-receptionist-medical-1.1.0.zip`
- SHA256: `9236b44436c9b3b70e1c0f4235e7f99c789b0f34b2a35a641c24781a7e9b6a99`
- Files: 54
- Deterministic mtime: `2026-11-28T00:00:00.000Z`
- External copies: none; this release is self-contained under v1.1/

Reproduce:

```bash
# From this build's root directory
npm run build:release
sha256sum release/ai-receptionist-medical-1.1.0.zip
```

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes `node_modules`, `dist`,
`release`, `.wrangler`, `.git` and any local `.dev.vars` secrets.
