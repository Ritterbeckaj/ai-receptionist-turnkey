# Security - AI Receptionist for Chiropractic Offices

Version 1.2.0.

## Reporting a vulnerability

Email [security contact] with a description, reproduction steps and impact.
Please do not open public issues for suspected vulnerabilities. Target
acknowledgement within 2 business days; a coordinated disclosure window of 90
days is the default.

## Supported versions

The 1.2.x line is supported. Older lines get fixes only on request.

## Authentication and authorization model

| Surface | Guard |
| --- | --- |
| Admin HTTP (`/api/events`, `/api/admin/clear`, `/api/tenants/resolve`, `/api/telnyx/token`) | `ADMIN_TOKEN` via `x-admin-token` header or `token` query. Fails closed when unset. Explicit lab flags can reopen it (`ALLOW_UNAUTHENTICATED_ADMIN`, `ALLOW_UNAUTHENTICATED_AGENT_ADMIN`). |
| Agent `/state` and `/configure` | same admin token guard |
| Twilio inbound webhooks | `X-Twilio-Signature` HMAC-SHA1 verified with `TWILIO_AUTH_TOKEN` |
| Telnyx inbound webhooks | Ed25519 signature with `TELNYX_PUBLIC_KEY`, else `x-webhook-token` |
| Generic / email JSON webhooks | `x-webhook-token` compared in constant time with `WEBHOOK_TOKEN` |
| Twilio voice upgrade | Twilio signature, else `VOICE_UPGRADE_TOKEN`, else denied |
| Escalation webhooks | HMAC-SHA256 signature with `ESCALATION_WEBHOOK_TOKEN`; timestamped |

Signature comparisons are constant-time. Outbound webhook URLs must be public
HTTPS: localhost, private and link-local ranges are rejected (SSRF guard).

## Secret inventory

| Name | Purpose |
| --- | --- |
| `ADMIN_TOKEN` | admin API bearer |
| `VOICE_UPGRADE_TOKEN` | voice WebSocket upgrade for non-Twilio paths |
| `WEBHOOK_TOKEN` | shared token for generic and inbound email webhooks |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_FROM_NUMBER` | Twilio SMS, signature verification and voice |
| `TELNYX_API_KEY` / `TELNYX_FROM_NUMBER` / `TELNYX_PUBLIC_KEY` / `TELNYX_CREDENTIAL_CONNECTION_ID` | Telnyx SMS and WebRTC voice |
| `ELEVENLABS_API_KEY` / `ELEVENLABS_VOICE_ID` | PCM TTS/STT for telephony |
| `RESEND_API_KEY` / `SENDGRID_API_KEY` / `MAILGUN_API_KEY` / `MAILGUN_DOMAIN` | outbound email providers (one of) |
| `EMAIL_WEBHOOK_TOKEN` | token sent with generic email webhook deliveries |
| `CALENDAR_API_KEY` (or referenced binding) | calendar webhook auth |
| `ESCALATION_WEBHOOK_TOKEN` | signing key for escalation delivery |

Bindings (not secrets): `DB`, `AI`, `ASSETS`, `SIDE_EFFECTS`, `SIDE_EFFECTS_DLQ`,
`RECEPTIONIST`, `PHONE_RECEPTIONIST`, optional `EMAIL`.

Rotate any credential that has appeared in logs, chat history or a shared
screen. D1 stores only binding *references* for calendar credentials, never the
values.

## Hardening checklist before going live

- Set `ADMIN_TOKEN` to a long random value; leave all lab flags unset.
- Set `WEBHOOK_TOKEN` and use provider signatures where available.
- Configure `ALLOWED_ORIGIN` to the widget's origin instead of `*`.
- Keep `.dev.vars` out of version control (it is gitignored here).
- Restrict Cloudflare account access and use scoped API tokens for deploys.
- Review the privacy policy fields (contact, jurisdiction) before launch.

## Known limits (deployment-level)

- Inbound spoofing: without an Authentication-Results header (SPF/DKIM/DMARC) the
  sender From is only as trustworthy as the receiving mail system. Cloudflare
  MX enforces the sender domain DMARC policy before delivery; behind another
  gateway, pass the header through so failed mail is skipped.
- Auto-reply abuse: bounces, vacation responders and list mail are detected by
  headers, and mailer-daemon/no-reply senders are never answered. The Worker has
  no per-sender rate limit: add a rate limit or WAF rule in front of the email
  webhook for public deployments.
- Dedupe: webhook deliveries are deduplicated through D1 (atomic insert). The
  in-memory fallback does not survive across isolates, so configure D1 in
  production.
- Email opt-outs are deployment-wide: one address is suppressed for every
  tenant served by the Worker.
