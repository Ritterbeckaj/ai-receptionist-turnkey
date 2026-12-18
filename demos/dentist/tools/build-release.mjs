/**
 * Deterministic, self-contained release builder.
 *
 * Produces one sanitized ZIP containing source, tests, docs, deploy assets,
 * demo UI and reproducible config. No credentials, build output or node_modules.
 * Package metadata comes from package.json; the vertical comes from wrangler.jsonc.
 * External desktop copies are opt-in via RELEASE_COPY_DIRS (comma-separated).
 *
 * Run: npm run build:release
 */
import { cp, mkdir, readFile, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const releaseDir = path.join(root, "release");
const excluded = new Set([
  "release", ".git", "node_modules", "dist", ".dev.vars", ".wrangler", ".DS_Store",
]);
const FIXED_MTIME = new Date("2026-11-28T00:00:00.000Z");

const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const wrangler = JSON.parse(await readFile(path.join(root, "wrangler.jsonc"), "utf8"));
const version = String(pkg.version || "1.1.0");
const name = String(pkg.name || "ai-receptionist");
const vertical = String(wrangler?.vars?.DEFAULT_VERTICAL || "unknown");
const archiveName = `${name}-${version}.zip`;
const desktopDirs = String(process.env.RELEASE_COPY_DIRS || "")
  .split(",")
  .map((item) => item.trim())
  .filter(Boolean);

async function copyTree(src, dst) {
  await mkdir(dst, { recursive: true });
  for (const entry of await readdir(src, { withFileTypes: true })) {
    if (excluded.has(entry.name)) continue;
    const from = path.join(src, entry.name);
    const to = path.join(dst, entry.name);
    if (entry.isDirectory()) await copyTree(from, to);
    else await cp(from, to);
  }
}

async function collectFiles(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await collectFiles(full, base));
    else out.push(path.relative(base, full).split(path.sep).join("/"));
  }
  return out.sort();
}

async function sha256(file) {
  return createHash("sha256").update(await readFile(file)).digest("hex");
}

function fileList(file) {
  return execFileSync("unzip", ["-Z1", file], { encoding: "utf8" })
    .trim()
    .split("\n")
    .filter(Boolean)
    .sort();
}

await mkdir(releaseDir, { recursive: true });
const stage = path.join(releaseDir, "stage");
await rm(stage, { recursive: true, force: true });
await copyTree(root, stage);

const stagedFiles = await collectFiles(stage);
for (const rel of stagedFiles) await utimes(path.join(stage, rel), FIXED_MTIME, FIXED_MTIME);

const archive = path.join(releaseDir, archiveName);
await rm(archive, { force: true });
execFileSync("zip", ["-X", "-D", "-q", archive, "-@"], {
  cwd: stage,
  input: `${stagedFiles.join("\n")}\n`,
});

for (const desktopDir of desktopDirs) {
  await mkdir(desktopDir, { recursive: true });
  await cp(archive, path.join(desktopDir, archiveName));
}

const files = fileList(archive);
const hash = await sha256(archive);
const manifest = {
  product: name,
  version,
  vertical,
  deterministicMtime: FIXED_MTIME.toISOString(),
  archive: `release/${archiveName}`,
  externalCopies: desktopDirs.map((dir) => path.join(dir, archiveName)),
  sha256: hash,
  fileCount: files.length,
  files,
};
await writeFile(path.join(releaseDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

const record = `# ${name} — Release Hash Record

- Version: ${version}
- Vertical: \`${vertical}\`
- Archive: \`${archiveName}\`
- SHA256: \`${hash}\`
- Files: ${files.length}
- Deterministic mtime: \`${FIXED_MTIME.toISOString()}\`
- External copies: ${desktopDirs.length ? desktopDirs.map((dir) => `\`${path.join(dir, archiveName)}\``).join(", ") : "none; this release is self-contained under v1.1/"}

Reproduce:

\`\`\`bash
# From this build's root directory
npm run build:release
sha256sum release/${archiveName}
\`\`\`

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes \`node_modules\`, \`dist\`,
\`release\`, \`.wrangler\`, \`.git\` and any local \`.dev.vars\` secrets.
`;
await writeFile(path.join(releaseDir, "HASHES.md"), record, "utf8");

console.log(`Release archive: release/${archiveName}`);
console.log(`SHA256: ${hash}`);
console.log(`Files: ${files.length}`);
