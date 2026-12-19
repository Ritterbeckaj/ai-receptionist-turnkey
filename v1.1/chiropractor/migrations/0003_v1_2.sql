-- AI Receptionist v1.2: email channel opt-outs and per-tenant email addresses.
-- Safe to apply once through `wrangler d1 migrations apply DB`.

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
