# ai-receptionist-chiropractor — Release Hash Record

- Version: 1.2.0
- Vertical: `chiropractic`
- Archive: `ai-receptionist-chiropractor-1.2.0.zip`
- SHA256: `6ae811c01c9403f2439c34c49080f392f683bae1b001c465f5a12d45d807007c`
- Files: 65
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
