#!/usr/bin/env bash
# One-command Cloudflare deployment for the AI Receptionist.
# Usage: npm run deploy:cloudflare
# Auth: npx wrangler login  OR  export CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=...
set -euo pipefail
cd "$(dirname "$0")/.."

APP_NAME="${APP_NAME:-ai-receptionist-chiropractor}"
DB_NAME="${DB_NAME:-ai-receptionist}"
QUEUE_NAME="${QUEUE_NAME:-ai-receptionist-side-effects}"
DLQ_NAME="${DLQ_NAME:-${QUEUE_NAME}-dlq}"
REQUESTED_DB_ID="${DB_ID:-}"
SET_SECRETS="${SET_SECRETS:-0}"

echo "[1/6] Checking Cloudflare authentication"
if ! npx wrangler whoami >/dev/null 2>&1; then
  echo "Not authenticated. Run 'npx wrangler login' or set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID."
  exit 1
fi

echo "[2/6] Applying npm dependencies"
npm ci --no-audit --no-fund

echo "[3/6] Creating D1 database '${DB_NAME}' if needed"
DB_OUTPUT=$(npx wrangler d1 create "$DB_NAME" 2>&1 || true)
DB_ID=$(printf '%s' "$DB_OUTPUT" | grep -Eo '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1 || true)
if [ -z "$DB_ID" ]; then
  DB_ID=$(npx wrangler d1 list --json 2>/dev/null | node -e '
    let raw = "";
    process.stdin.on("data", (chunk) => { raw += chunk; });
    process.stdin.on("end", () => {
      try {
        const rows = JSON.parse(raw);
        const name = process.argv[1];
        const row = (Array.isArray(rows) ? rows : []).find((item) => item.name === name);
        process.stdout.write(row?.uuid || row?.id || "");
      } catch { process.stdout.write(""); }
    });
  ' "$DB_NAME")
fi
if [ -z "$DB_ID" ]; then
  echo "Could not resolve a database id. Create it manually:"
  echo "  npx wrangler d1 create '$DB_NAME'"
  echo "Then pass the id: DB_ID=<uuid> npm run deploy:cloudflare"
  exit 1
fi
DB_ID="${DB_ID_OVERRIDE:-${REQUESTED_DB_ID:-$DB_ID}}"

echo "[4/6] Creating queues '${QUEUE_NAME}' and '${DLQ_NAME}' if needed"
npx wrangler queues create "$QUEUE_NAME" >/dev/null 2>&1 || true
npx wrangler queues create "$DLQ_NAME" >/dev/null 2>&1 || true

echo "[5/6] Writing resource ids into wrangler.jsonc and applying schema"
node tools/configure-deployment.mjs --database-id "$DB_ID" --queue "$QUEUE_NAME" --dlq "$DLQ_NAME" --name "$APP_NAME"
npx wrangler d1 migrations apply DB --remote

if [ "$SET_SECRETS" = "1" ]; then
  echo "[optional] Setting secrets interactively"
  bash deploy/set-secrets.sh
fi

echo "[6/6] Deploying Worker"
npx wrangler deploy

echo ""
echo "Deployed: https://${APP_NAME}.<your-subdomain>.workers.dev"
echo "Next: insert tenant rows from schema.sql examples, point Twilio/Telnyx webhooks at /twilio/voice and /webhooks/*, then run npm run verify locally."
