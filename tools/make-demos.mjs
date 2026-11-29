/**
 * Generate the local demos/ tree: one isolated, credential-free demo per
 * specialty plus a shared dependency install and SETUP.md.
 *
 * Usage (from the repository root):
 *   node tools/make-demos.mjs [output-dir]
 *
 * Default output: ../ai/demos relative to the repository root. Files that are
 * generated, secret-bearing or irrelevant to a runnable demo are excluded.
 */
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.resolve(process.argv[2] || process.env.DEMOS_OUT || path.join(path.dirname(ROOT), "ai", "demos"));
const BUILDS = [
  ["dentist", 8810, "Emergency triage + new-patient booking"],
  ["chiropractor", 8811, "Recurring rescheduling + recall"],
  ["vet", 8812, "Overflow + emergency triage"],
  ["massage", 8813, "After-hours + weekend booking"],
  ["medical", 8814, "Front-desk deflection + no-hold FAQs"],
];
const EXCLUDE = new Set(["release", "dist", "node_modules", ".wrangler", ".git", ".dev.vars"]);

await mkdir(OUT, { recursive: true });
for (const [build] of BUILDS) {
  const src = path.join(ROOT, build);
  const dst = path.join(OUT, build);
  await rm(dst, { recursive: true, force: true });
  await mkdir(dst, { recursive: true });
  for (const entry of await readdir(src, { withFileTypes: true })) {
    if (EXCLUDE.has(entry.name)) continue;
    if (entry.name.endsWith(".log") || entry.name.endsWith(".zip")) continue;
    await cp(path.join(src, entry.name), path.join(dst, entry.name), { recursive: true });
  }
}

const basePkg = JSON.parse(await readFile(path.join(ROOT, "dentist", "package.json"), "utf8"));
const sharedPkg = {
  name: "ai-receptionist-demos",
  version: "1.0.0",
  private: true,
  type: "module",
  description: "Shared dependencies for the five credential-free AI receptionist demos.",
  scripts: {},
  engines: basePkg.engines,
  dependencies: basePkg.dependencies,
  devDependencies: basePkg.devDependencies,
};
await writeFile(path.join(OUT, "package.json"), `${JSON.stringify(sharedPkg, null, 2)}\n`, "utf8");

const rows = BUILDS.map(([b, port, focus]) => `| \`${b}/\` | ${port} | ${focus} | \`npm --prefix ${b} run demo\` |`).join("\n");
const setup = `# Demo setup — five AI Receptionists

Each directory is a standalone copy of the corresponding verified build. The demos are deterministic and credential-free: they never send real SMS, email, CRM, calendar or phone calls.

| Directory | Port | Focus | Run |
|---|---:|---|---|
${rows}

## Prerequisites

- Node.js 22 or newer.
- One-time shared dependency install from this \`demos/\` directory:

\`\`\`bash
cd /home/aj/Desktop/ai/demos
npm install
\`\`\`

All five demos resolve modules from \`demos/node_modules\`. If you prefer fully isolated copies, run \`npm install\` inside each specialty directory instead.

## Run

Start one or more demos in separate terminals:

\`\`\`bash
cd /home/aj/Desktop/ai/demos
PORT=8810 npm --prefix dentist run demo
PORT=8811 npm --prefix chiropractor run demo
PORT=8812 npm --prefix vet run demo
PORT=8813 npm --prefix massage run demo
PORT=8814 npm --prefix medical run demo
\`\`\`

Each server prints its listening URL. Open \`http://localhost:<port>/\` for the specialty-labeled UI.

## Endpoints

| Endpoint | Purpose |
|---|---|
| \`GET /api/health\` | Build identity and provider status |
| \`GET /api/specialty\` | Hook map, capacity, KPIs, rules and seeded scenarios |
| \`POST /api/chat\` | Deterministic niche decision and back-office events |
| \`POST /api/voice/connect\` | Simulated voice call with a five-entry hook trace |
| \`POST /api/demo/seed\` | All specialty scenarios replayed through the service |

Example smoke test against the dentist demo:

\`\`\`bash
curl http://localhost:8810/api/health
curl http://localhost:8810/api/specialty
curl -X POST http://localhost:8810/api/demo/seed -H 'content-type: application/json' -d '{}'
curl -X POST http://localhost:8810/api/voice/connect -H 'content-type: application/json' -d '{}'
\`\`\`

Set \`DEMO_NOW=2026-11-29T10:30:00\` to pin the demo clock. Run \`npm --prefix <build> test\` with \`SPECIALTY_TEST_PORT=<port>\` if you want the suites isolated from the demo servers.

## Regenerate

From the repository root:

\`\`\`bash
node tools/make-demos.mjs /home/aj/Desktop/ai/demos
\`\`\`

The generator copies source, tests, docs, deploy templates and public assets, and excludes \`release/\`, \`dist/\`, \`node_modules\`, \`.wrangler\`, \`.git\`, \`.dev.vars\` and log or ZIP files. Deployment instructions for the real Cloudflare builds are in \`docs/DEPLOYMENT.md\`.
`;
await writeFile(path.join(OUT, "SETUP.md"), setup, "utf8");

console.log(`Generated ${BUILDS.length} demos in ${OUT}`);
