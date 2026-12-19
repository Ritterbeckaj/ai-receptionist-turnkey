-- AI Receptionist service schema (D1 / SQLite), v1.2.0
-- Managed upgrades: wrangler d1 migrations apply DB
-- Existing v1.0 databases MUST run migrations/0002_v1_1.sql; re-applying this
-- fresh-install schema does not ALTER existing tables.
-- Manual local: wrangler d1 execute ai-receptionist --local --file=schema.sql
-- Manual remote: wrangler d1 execute ai-receptionist --remote --file=schema.sql

CREATE TABLE IF NOT EXISTS events (
  id          TEXT PRIMARY KEY,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  type        TEXT NOT NULL,
  channel     TEXT NOT NULL,
  label       TEXT NOT NULL,
  detail      TEXT,
  vertical    TEXT,
  tier        TEXT,
  session_id  TEXT,
  tenant_id   TEXT,
  to_number   TEXT
);

CREATE INDEX IF NOT EXISTS idx_events_created_at ON events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_session ON events(session_id);
CREATE INDEX IF NOT EXISTS idx_events_tenant ON events(tenant_id);
CREATE INDEX IF NOT EXISTS idx_events_to_number ON events(to_number);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id          TEXT PRIMARY KEY,
  provider    TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_received_at ON webhook_deliveries(received_at DESC);

CREATE TABLE IF NOT EXISTS leads (
  id          TEXT PRIMARY KEY,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  session_id  TEXT,
  vertical    TEXT,
  tier        TEXT,
  name        TEXT,
  phone       TEXT,
  email       TEXT,
  intent      TEXT,
  payload     TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_leads_created_at ON leads(created_at DESC);

CREATE TABLE IF NOT EXISTS bookings (
  id              TEXT PRIMARY KEY,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  session_id      TEXT,
  vertical        TEXT,
  tier            TEXT,
  customer_name   TEXT,
  phone           TEXT,
  service         TEXT,
  requested_day   TEXT,
  requested_time  TEXT,
  timezone        TEXT,
  status          TEXT NOT NULL DEFAULT 'held',
  payload         TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bookings_created_at ON bookings(created_at DESC);

CREATE TABLE IF NOT EXISTS call_summaries (
  id          TEXT PRIMARY KEY,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  session_id  TEXT,
  vertical    TEXT,
  tier        TEXT,
  reason      TEXT,
  outcome     TEXT,
  payload     TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_call_summaries_created_at ON call_summaries(created_at DESC);

CREATE TABLE IF NOT EXISTS opt_outs (
  phone       TEXT PRIMARY KEY,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  source      TEXT NOT NULL DEFAULT 'sms'
);

-- Multi-tenant configuration. One Worker serves all clients; the inbound
-- destination number selects the row. Secrets are NOT stored here — only the
-- name of the Worker secret binding is stored (calendar_api_key_ref).
CREATE TABLE IF NOT EXISTS tenants (
  id                       TEXT PRIMARY KEY,
  slug                     TEXT NOT NULL UNIQUE,
  name                     TEXT NOT NULL,
  vertical_id              TEXT NOT NULL DEFAULT 'dental',
  tier_id                  TEXT NOT NULL DEFAULT 'starter',
  state                    TEXT,
  business_name            TEXT,
  business_hours           TEXT,
  timezone                 TEXT,
  greeting_override        TEXT,
  prompt_override          TEXT,
  ai_disclosure_policy     TEXT NOT NULL DEFAULT 'always',
  ai_disclosure_text       TEXT,
  recording_enabled        INTEGER NOT NULL DEFAULT 1,
  recording_consent_model  TEXT,
  recording_disclaimer     TEXT,
  escalation_webhook_url   TEXT,
  calendar_provider        TEXT NOT NULL DEFAULT 'generic',
  calendar_api_key_ref     TEXT NOT NULL DEFAULT 'CALENDAR_API_KEY',
  config_json              TEXT,
  active                   INTEGER NOT NULL DEFAULT 1,
  created_at               TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tenant_phone_numbers (
  to_number   TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id),
  label       TEXT,
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tenant_phone_active ON tenant_phone_numbers(to_number, active);

-- Example onboarding rows (adjust numbers and secrets before applying):
-- INSERT INTO tenants (id, slug, name, vertical_id, tier_id, state, business_name, business_hours, timezone, calendar_provider, calendar_api_key_ref, recording_consent_model)
-- VALUES ('t_bright', 'bright-smile', 'Bright Smile Dental', 'dental', 'pro', 'CA', 'Bright Smile Dental', 'Mon-Fri 08:00-17:00', 'America/Los_Angeles', 'google', 'BRIGHT_CALENDAR_KEY', 'all_party');
-- INSERT INTO tenant_phone_numbers (to_number, tenant_id, label)
-- VALUES ('+14155550100', 't_bright', 'Main line');

CREATE TABLE IF NOT EXISTS email_opt_outs (
  email       TEXT PRIMARY KEY COLLATE NOCASE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  source      TEXT NOT NULL DEFAULT 'email'
);

CREATE TABLE IF NOT EXISTS tenant_email_addresses (
  email       TEXT PRIMARY KEY COLLATE NOCASE,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id),
  label       TEXT,
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tenant_email_active ON tenant_email_addresses(email, active);
