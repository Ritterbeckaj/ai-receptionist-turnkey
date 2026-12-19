/**
 * Static syntax and configuration checks. No network, no credentials.
 * Run: npm run check:syntax
 */
import { readdir, readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function walk(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (["node_modules", "release", "dist", ".git"].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walk(full, base));
    else out.push(path.relative(base, full).split(path.sep).join("/"));
  }
  return out.sort();
}

const files = await walk(root);
const modules = files.filter((file) => file.endsWith(".mjs"));
for (const file of modules) {
  execFileSync(process.execPath, ["--check", path.join(root, file)], { stdio: "pipe" });
}

const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const wrangler = JSON.parse(await readFile(path.join(root, "wrangler.jsonc"), "utf8"));
const schema = await readFile(path.join(root, "schema.sql"), "utf8");
const migration = await readFile(path.join(root, "migrations/0001_initial.sql"), "utf8");
const upgrade = await readFile(path.join(root, "migrations/0002_v1_1.sql"), "utf8");
const emailUpgrade = await readFile(path.join(root, "migrations/0003_v1_2.sql"), "utf8");

for (const script of ["test", "demo", "build:release", "check:syntax", "check:worker", "verify", "deploy"]) {
  if (!pkg.scripts?.[script]) throw new Error(`package.json missing script: ${script}`);
}
if (wrangler.main !== "src/worker.mjs") throw new Error("wrangler main must be src/worker.mjs");
if (!wrangler.durable_objects?.bindings?.some((binding) => binding.class_name === "PhoneReceptionistAgent")) {
  throw new Error("wrangler.jsonc missing PhoneReceptionistAgent binding");
}
if (!wrangler.d1_databases?.[0]?.binding) throw new Error("wrangler.jsonc missing D1 binding");
if (!wrangler.queues?.producers?.[0]?.binding) throw new Error("wrangler.jsonc missing queue producer");
if (!wrangler.queues?.producers?.[1]?.binding) throw new Error("wrangler.jsonc missing DLQ producer");
if (!wrangler.queues?.consumers?.[0]?.dead_letter_queue) throw new Error("wrangler.jsonc missing consumer DLQ route");
if (!wrangler.queues?.consumers?.[1]?.queue) throw new Error("wrangler.jsonc missing DLQ consumer");
if (!schema.includes("CREATE TABLE IF NOT EXISTS tenants")) throw new Error("schema.sql missing tenants table");
if (!schema.includes("tenant_phone_numbers")) throw new Error("schema.sql missing tenant_phone_numbers table");
if (schema === migration) throw new Error("schema.sql must include the v1.1 upgrade columns/table");
for (const token of ["tenant_id", "to_number", "webhook_deliveries"]) {
  if (!schema.includes(token)) throw new Error(`schema.sql missing v1.1 token: ${token}`);
}
for (const token of ["ALTER TABLE events ADD COLUMN tenant_id", "ALTER TABLE events ADD COLUMN to_number", "CREATE TABLE IF NOT EXISTS webhook_deliveries"]) {
  if (!upgrade.includes(token)) throw new Error(`migrations/0002_v1_1.sql missing: ${token}`);
}
if (!schema.includes("email_opt_outs")) throw new Error("schema.sql missing email_opt_outs table");
for (const token of ["CREATE TABLE IF NOT EXISTS email_opt_outs", "CREATE TABLE IF NOT EXISTS tenant_email_addresses"]) {
  if (!emailUpgrade.includes(token)) throw new Error(`migrations/0003_v1_2.sql missing: ${token}`);
}
if (schema.includes("api_key") && !schema.includes("calendar_api_key_ref")) {
  throw new Error("schema.sql stores an api_key column without a reference column");
}

console.log(`Syntax OK: ${modules.length} ES modules checked`);
console.log(`Config OK: package.json, wrangler.jsonc, schema.sql, migrations/0001_initial.sql, migrations/0002_v1_1.sql, migrations/0003_v1_2.sql`);
