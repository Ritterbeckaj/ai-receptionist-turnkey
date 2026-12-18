#!/usr/bin/env bash
# Interactive secret setup. Secrets are never written to D1, wrangler.jsonc or ZIPs.
# Usage: npm run secrets
set -euo pipefail
cd "$(dirname "$0")/.."

DEFAULT_NAMES=(
  ADMIN_TOKEN WEBHOOK_TOKEN ALLOWED_ORIGIN
  TWILIO_ACCOUNT_SID TWILIO_AUTH_TOKEN TWILIO_FROM_NUMBER
  TELNYX_API_KEY TELNYX_FROM_NUMBER TELNYX_CREDENTIAL_CONNECTION_ID TELNYX_PUBLIC_KEY
  ELEVENLABS_API_KEY ELEVENLABS_VOICE_ID
  CRM_WEBHOOK_URL EMAIL_WEBHOOK_URL CALENDAR_WEBHOOK_URL CALENDAR_API_KEY ESCALATION_WEBHOOK_URL ESCALATION_WEBHOOK_TOKEN
  DEFAULT_STATE AI_DISCLOSURE_POLICY RECORDING_CONSENT_MODEL
)

NAMES=("$@")
if [ ${#NAMES[@]} -eq 0 ]; then NAMES=("${DEFAULT_NAMES[@]}"); fi

echo "Setting ${#NAMES[@]} secrets. Press Enter with an empty value to skip a secret."
for name in "${NAMES[@]}"; do
  echo "Secret: $name"
  if [ -n "${!name:-}" ]; then
    printf '%s' "${!name}" | npx wrangler secret put "$name"
  else
    npx wrangler secret put "$name" || true
  fi
done

echo "ALLOW_UNAUTHENTICATED_ADMIN and ALLOW_UNAUTHENTICATED_AGENT_ADMIN are lab-only flags; do not set them in production."
echo "Per-tenant calendar secrets use their own binding names from D1 calendar_api_key_ref."
echo "Example: npx wrangler secret put BRIGHT_CALENDAR_KEY"
