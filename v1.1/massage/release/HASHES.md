# ai-receptionist-massage — Release Hash Record

- Version: 1.2.0
- Vertical: `massage`
- Archive: `ai-receptionist-massage-1.2.0.zip`
- SHA256: `36a14d9060de857b748e64e040d1e2bcd90155daea99b82c17daba5674f7f42a`
- Files: 63
- Deterministic mtime: `2026-11-28T00:00:00.000Z`
- External copies: none; this release is self-contained under v1.1/

Reproduce:

```bash
# From this build's root directory
npm run build:release
sha256sum release/ai-receptionist-massage-1.2.0.zip
```

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes `node_modules`, `dist`,
`release`, `.wrangler`, `.git` and any local `.dev.vars` secrets.
