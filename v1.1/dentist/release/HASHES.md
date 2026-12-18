# ai-receptionist-dentist — Release Hash Record

- Version: 1.1.0
- Vertical: `dental`
- Archive: `ai-receptionist-dentist-1.1.0.zip`
- SHA256: `622f18827394319215b0fc28fd9efc097938fad1cee3c5ca61d6ee6032e92d0c`
- Files: 54
- Deterministic mtime: `2026-11-28T00:00:00.000Z`
- External copies: none; this release is self-contained under v1.1/

Reproduce:

```bash
# From this build's root directory
npm run build:release
sha256sum release/ai-receptionist-dentist-1.1.0.zip
```

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes `node_modules`, `dist`,
`release`, `.wrangler`, `.git` and any local `.dev.vars` secrets.
