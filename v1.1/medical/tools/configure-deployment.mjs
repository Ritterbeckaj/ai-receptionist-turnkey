/**
 * Patches wrangler.jsonc with real resource IDs before deployment.
 * Usage: node tools/configure-deployment.mjs --database-id UUID --database-name NAME --queue NAME --dlq NAME --name WORKER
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
const databaseName = option("--database-name");
const queue = option("--queue");
const name = option("--name");
const dlq = option("--dlq");

if (databaseId) config.d1_databases[0].database_id = databaseId;
if (databaseName) config.d1_databases[0].database_name = databaseName;
if (queue) {
  config.queues.producers[0].queue = queue;
  config.queues.consumers[0].queue = queue;
}
if (dlq) {
  config.queues.producers[1].queue = dlq;
  config.queues.consumers[0].dead_letter_queue = dlq;
  config.queues.consumers[1].queue = dlq;
}
if (name) config.name = name;

await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
console.log(`Configured worker=${config.name} database=${config.d1_databases[0].database_name} (${config.d1_databases[0].database_id}) queue=${config.queues.producers[0].queue} dlq=${config.queues.producers[1].queue}`);
