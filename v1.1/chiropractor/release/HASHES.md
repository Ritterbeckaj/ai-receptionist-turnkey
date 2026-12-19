# ai-receptionist-chiropractor — Release Hash Record

- Version: 1.2.0
- Vertical: `chiropractic`
- Archive: `ai-receptionist-chiropractor-1.2.0.zip`
- SHA256: `35aee12c00b27a8166715424ee2bb9e232e69b0c1a69d917fae4b95b00571a21`
- Files: 63
- Deterministic mtime: `2026-11-28T00:00:00.000Z`
- External copies: none; this release is self-contained under v1.1/

Reproduce:

```bash
# From this build's root directory
npm run build:release
sha256sum release/ai-receptionist-chiropractor-1.2.0.zip
```

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes `node_modules`, `dist`,
`release`, `.wrangler`, `.git` and any local `.dev.vars` secrets.
