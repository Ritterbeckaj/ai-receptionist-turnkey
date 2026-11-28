/**
 * Deterministic release builder for Chiropractic Recurring Care Receptionist.
 *
 * Produces one sanitized ZIP containing source, tests, docs, deploy assets,
 * demo UI and reproducible config. No credentials, build output or node_modules.
 * Determinism: fixed mtime, sorted file list, zip -X -D (no host metadata,
 * no directory entries). Run twice and compare SHA256.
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
const desktopDirs = [path.join(process.env.HOME || "/root", "Desktop"), "/home/aj/Desktop"];
const excluded = new Set([
  "release", ".git", "node_modules", "dist", ".dev.vars", ".DS_Store",
]);
const FIXED_MTIME = new Date("2026-11-27T00:00:00.000Z");
const archiveName = "ai-receptionist-chiropractor-1.0.0.zip";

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
for (const desktopDir of desktopDirs) await mkdir(desktopDir, { recursive: true });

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

for (const desktopDir of desktopDirs) await cp(archive, path.join(desktopDir, archiveName));

const files = fileList(archive);
const hash = await sha256(archive);
const manifest = {
  product: "ai-receptionist-chiropractor",
  version: "1.0.0",
  deterministicMtime: FIXED_MTIME.toISOString(),
  archive: `release/${archiveName}`,
  desktopCopies: desktopDirs.map((dir) => path.join(dir, archiveName)),
  sha256: hash,
  fileCount: files.length,
  files,
};
await writeFile(path.join(releaseDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

const record = `# Chiropractic Recurring Care Receptionist — Release Hash Record

- Version: 1.0.0
- Specialty: \`chiropractor\`
- Archive: \`${archiveName}\`
- SHA256: \`${hash}\`
- Files: ${files.length}
- Deterministic mtime: \`${FIXED_MTIME.toISOString()}\`
- Desktop copies: ${desktopDirs.map((dir) => `\`${path.join(dir, archiveName)}\``).join(", ")}

Reproduce:

\`\`\`bash
cd "/home/aj/Desktop/final ai receptionists/chiropractor"
npm run build:release
sha256sum release/${archiveName}
\`\`\`

The archive contains source, tests, docs, deploy templates, public demo assets,
schema/migrations and configuration. It excludes \`node_modules\`, \`dist\`,
\`release\`, \`.git\` and any local \`.dev.vars\` secrets.
`;
await writeFile(path.join(releaseDir, "HASHES.md"), record, "utf8");
for (const desktopDir of desktopDirs) {
  await writeFile(path.join(desktopDir, "AI-RECEPTIONIST-CHIROPRACTOR-RELEASE-HASHES.md"), record, "utf8");
}

console.log(`Release archive: release/${archiveName}`);
console.log(`SHA256: ${hash}`);
console.log(`Files: ${files.length}`);
