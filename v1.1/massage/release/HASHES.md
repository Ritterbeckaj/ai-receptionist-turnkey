# ai-receptionist-massage — Release Hash Record

- Version: 1.2.0
- Vertical: `massage`
- Archive: `ai-receptionist-massage-1.2.0.zip`
- SHA256: `7ad5e241449fb2587336daacf2d95d67d595fe5426bc0e161f1e44dd3f24e3b4`
- Files: 65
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
