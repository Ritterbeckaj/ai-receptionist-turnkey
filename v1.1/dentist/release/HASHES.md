# ai-receptionist-dentist — Release Hash Record

- Version: 1.2.0
- Vertical: `dental`
- Archive: `ai-receptionist-dentist-1.2.0.zip`
- SHA256: `d11d808ec101076c9dee27679b444fa95b1c91b371f31e34b0f42c7efb2ce7ff`
- Files: 63
- Deterministic mtime: `2026-11-28T00:00:00.000Z`
- External copies: none; this release is self-contained under v1.1/

Reproduce:

```bash
# From this build's root directory
npm run build:release
sha256sum release/ai-receptionist-dentist-1.2.0.zip
```

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes `node_modules`, `dist`,
`release`, `.wrangler`, `.git` and any local `.dev.vars` secrets.
