# Copyright and notices - AI Receptionist for Chiropractic Offices

Version 1.2.0. Build directory `chiropractor`.

## Ownership

Copyright (c) 2026 The AI Receptionist Authors. All rights reserved except as
licensed below.

> Operator note: before distributing this package, replace "The AI Receptionist
> Authors" with the legal entity that will own and ship the product, in this file
> and in `LICENSE`.

## License

This product is released under the MIT License. The full text is in `LICENSE`.

You may use, copy, modify, merge, publish, distribute, sublicense and sell copies
of the software, provided the copyright notice and permission notice are kept in
all copies or substantial portions.

## Third-party components

This product is built on third-party open-source packages (Cloudflare Agents SDK,
the Vercel `ai` SDK, Cloudflare voice adapters, ElevenLabs adapter, Wrangler and
others). They are not vendored into this package: they are restored by
`npm install` and each keeps its own license, as declared in its package
manifest. After installing dependencies you can list them with:

```bash
npx license-checker --summary
```

Nothing in the MIT license above overrides those licenses.

## Content notes

- Practice names, prices, hours and FAQ answers in `src/verticals.mjs` are
  illustrative defaults for demos, not clinical or financial guidance.
- Business metrics (for example conservative new-patient value thresholds) are
  labeled assumptions in `src/specialty.mjs`, not measured results.
- The product makes no diagnosis and gives no treatment plan. It routes urgent
  cases to emergency services and to on-call staff.
