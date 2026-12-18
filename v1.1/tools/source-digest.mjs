/**
 * Reproducible source digest for a standalone specialty build.
 *
 * Excludes generated, local-only and self-referential surfaces:
 *   docs/VERIFICATION-RECORD.md, release/, dist/, node_modules/, .git/
 *
 * Method: sorted relative paths; for each file compute SHA256(bytes), then feed
 * `<file-sha256>  <relative-path>\n` into a second SHA256. The result is printed
 * as one lowercase hex string.
 *
 * Usage from a build root:
 *   node ../tools/source-digest.mjs .
 */
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const root = process.argv[2];
if (!root) {
  console.error("usage: node source-digest.mjs <build-root>");
  process.exit(2);
}

async function walk(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walk(full, base));
    else if (entry.isFile()) out.push(path.relative(base, full).split(path.sep).join("/"));
  }
  return out.sort();
}

const files = (await walk(path.resolve(root))).filter((rel) =>
  rel !== "docs/VERIFICATION-RECORD.md" &&
  !rel.startsWith("release/") &&
  !rel.startsWith("dist/") &&
  !rel.startsWith("node_modules/") &&
  !rel.startsWith(".git/")
);

const main = createHash("sha256");
for (const rel of files) {
  const bytes = await readFile(path.join(path.resolve(root), rel));
  const fileHash = createHash("sha256").update(bytes).digest("hex");
  main.update(`${fileHash}  ${rel}\n`);
}
console.log(main.digest("hex"));
