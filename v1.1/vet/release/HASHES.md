# ai-receptionist-vet — Release Hash Record

- Version: 1.1.0
- Vertical: `veterinary`
- Archive: `ai-receptionist-vet-1.1.0.zip`
- SHA256: `b7adf279e6c29db3f306c4b0d8f67fd3ef6982b63557d92069c16f5d35b10ef9`
- Files: 54
- Deterministic mtime: `2026-11-28T00:00:00.000Z`
- External copies: none; this release is self-contained under v1.1/

Reproduce:

```bash
# From this build's root directory
npm run build:release
sha256sum release/ai-receptionist-vet-1.1.0.zip
```

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes `node_modules`, `dist`,
`release`, `.wrangler`, `.git` and any local `.dev.vars` secrets.
