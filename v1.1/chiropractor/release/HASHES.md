# ai-receptionist-chiropractor — Release Hash Record

- Version: 1.1.0
- Vertical: `chiropractic`
- Archive: `ai-receptionist-chiropractor-1.1.0.zip`
- SHA256: `1c02525cfd9909efe4af55e2617f2f0e710ad8ca4fd4b4fb2dc09936eeaf4d65`
- Files: 54
- Deterministic mtime: `2026-11-28T00:00:00.000Z`
- External copies: none; this release is self-contained under v1.1/

Reproduce:

```bash
# From this build's root directory
npm run build:release
sha256sum release/ai-receptionist-chiropractor-1.1.0.zip
```

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes `node_modules`, `dist`,
`release`, `.wrangler`, `.git` and any local `.dev.vars` secrets.
