/**
 * Patches wrangler.jsonc with real resource IDs before deployment.
 * Usage: node tools/configure-deployment.mjs --database-id UUID --queue NAME --name WORKER
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const configPath = path.join(root, "wrangler.jsonc");
const args = process.argv.slice(2);

function option(flag) {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : null;
}

const config = JSON.parse(await readFile(configPath, "utf8"));
const databaseId = option("--database-id");
const queue = option("--queue");
const name = option("--name");

if (databaseId) config.d1_databases[0].database_id = databaseId;
if (queue) {
  config.queues.producers[0].queue = queue;
  config.queues.consumers[0].queue = queue;
}
if (name) config.name = name;

await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
console.log(`Configured worker=${config.name} database=${config.d1_databases[0].database_id} queue=${config.queues.producers[0].queue}`);
