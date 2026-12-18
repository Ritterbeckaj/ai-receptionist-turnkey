# Demo setup — five AI Receptionists

Each directory is a standalone copy of the corresponding verified build. The demos are deterministic and credential-free: they never send real SMS, email, CRM, calendar or phone calls.

| Directory | Port | Focus | Run |
|---|---:|---|---|
| `dentist/` | 8810 | Emergency triage + new-patient booking | `npm --prefix dentist run demo` |
| `chiropractor/` | 8811 | Recurring rescheduling + recall | `npm --prefix chiropractor run demo` |
| `vet/` | 8812 | Overflow + emergency triage | `npm --prefix vet run demo` |
| `massage/` | 8813 | After-hours + weekend booking | `npm --prefix massage run demo` |
| `medical/` | 8814 | Front-desk deflection + no-hold FAQs | `npm --prefix medical run demo` |

## Prerequisites

- Node.js 22 or newer.
- One-time shared dependency install from this `demos/` directory:

```bash
cd /home/aj/Desktop/ai/demos
npm install
```

All five demos resolve modules from `demos/node_modules`. If you prefer fully isolated copies, run `npm install` inside each specialty directory instead.

## Run

Start one or more demos in separate terminals:

```bash
cd /home/aj/Desktop/ai/demos
PORT=8810 npm --prefix dentist run demo
PORT=8811 npm --prefix chiropractor run demo
PORT=8812 npm --prefix vet run demo
PORT=8813 npm --prefix massage run demo
PORT=8814 npm --prefix medical run demo
```

Each server prints its listening URL. Open `http://localhost:<port>/` for the specialty-labeled UI.

## Endpoints

| Endpoint | Purpose |
|---|---|
| `GET /api/health` | Build identity and provider status |
| `GET /api/specialty` | Hook map, capacity, KPIs, rules and seeded scenarios |
| `POST /api/chat` | Deterministic niche decision and back-office events |
| `POST /api/voice/connect` | Simulated voice call with a five-entry hook trace |
| `POST /api/demo/seed` | All specialty scenarios replayed through the service |

Example smoke test against the dentist demo:

```bash
curl http://localhost:8810/api/health
curl http://localhost:8810/api/specialty
curl -X POST http://localhost:8810/api/demo/seed -H 'content-type: application/json' -d '{}'
curl -X POST http://localhost:8810/api/voice/connect -H 'content-type: application/json' -d '{}'
```

Set `DEMO_NOW=<tomorrow>T10:30:00` to pin the demo clock. Run `npm --prefix <build> test` with `SPECIALTY_TEST_PORT=<port>` if you want the suites isolated from the demo servers.

## Regenerate

From the repository root:

```bash
node tools/make-demos.mjs /home/aj/Desktop/ai/demos
```

The generator copies source, tests, docs, deploy templates and public assets, and excludes `release/`, `dist/`, `node_modules`, `.wrangler`, `.git`, `.dev.vars` and log or ZIP files. Deployment instructions for the real Cloudflare builds are in `docs/DEPLOYMENT.md`.
