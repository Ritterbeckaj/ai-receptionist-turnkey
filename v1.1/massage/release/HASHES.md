# ai-receptionist-massage — Release Hash Record

- Version: 1.1.0
- Vertical: `massage`
- Archive: `ai-receptionist-massage-1.1.0.zip`
- SHA256: `150e06fcc61814d35b8cccb36bee70c4f91764c2169807a49c2a62f497b09a4f`
- Files: 54
- Deterministic mtime: `2026-11-28T00:00:00.000Z`
- External copies: none; this release is self-contained under v1.1/

Reproduce:

```bash
# From this build's root directory
npm run build:release
sha256sum release/ai-receptionist-massage-1.1.0.zip
```

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes `node_modules`, `dist`,
`release`, `.wrangler`, `.git` and any local `.dev.vars` secrets.
