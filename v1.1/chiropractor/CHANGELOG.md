# Changelog - AI Receptionist for Chiropractic Offices

All notable changes to this build. Format follows Keep a Changelog; the version
follows the release line.

## [1.2.0] - 2026-12-18

### Added

- Email channel (`src/email.mjs`):
  - Inbound raw-MIME parsing (multipart, base64, quoted-printable, RFC 2047
    encoded words, HTML fallback, quoted-history stripping, auto-reply
    detection).
  - Cloudflare Email Routing entrypoint `email(message, env, ctx)` in
    `src/worker.mjs` and `src/worker-core.mjs`.
  - JSON inbound webhook `POST /webhooks/email/inbound` guarded by
    `x-webhook-token`.
  - Outbound provider adapters with dry-run default: Cloudflare `send_email`
    binding (`EMAIL`), Resend, SendGrid, Mailgun, generic webhook.
  - Email templates per purpose (new lead, booking confirmation, call summary,
    follow-up, emergency handoff, inbound reply, opt-out confirmation).
  - Email opt-outs persisted in D1 (`email_opt_outs`), checked before every send,
    fail-closed on read errors.
  - Per-tenant inbound email addresses (`tenant_email_addresses`) resolved by
    destination address.
  - `migrations/0003_v1_2.sql` for existing databases.
- Per-specialty channel scripts for chat, voice and email, plus field-specific
  email templates in `src/specialty.mjs`.
- Channel-aware rule replies (`replyByChannel`) and an email greeting addendum.

### Changed

- Email lead jobs now only enqueue when a recipient address is known; the
  legacy email-webhook payload is kept for deployments without one.
- Version bumped to 1.2.0.

## [1.1.0]

Hardening and correctness release: admin routes fail closed, D1 SMS opt-outs,
idempotent webhooks, tenant attribution on events, queue retries and DLQ,
signed escalation delivery, constant-time comparison, SSRF-safe webhook URLs,
consent-gated voice storage. See `docs/VERIFICATION-RECORD.md` and the
repository-level `docs/V1.1-IMPROVEMENTS.md` for the full map.
