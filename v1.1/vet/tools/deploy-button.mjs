/**
 * Prints the official Deploy to Cloudflare button for a public GitHub/GitLab repo.
 * Usage: node tools/deploy-button.mjs https://github.com/OWNER/REPO
 * Docs: https://developers.cloudflare.com/workers/platform/deploy-button/
 */
const repo = process.argv[2] || process.env.DEPLOY_REPO || "";
if (!/^https:\/\/(github\.com|gitlab\.com)\/[^/]+\/[^/]+/.test(repo)) {
  console.error("Usage: node tools/deploy-button.mjs https://github.com/OWNER/REPO");
  process.exit(1);
}
const target = `https://deploy.workers.cloudflare.com/?url=${encodeURIComponent(repo)}`;
console.log(`[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](${target})`);
console.log(`\nDirect URL:\n${target}`);
