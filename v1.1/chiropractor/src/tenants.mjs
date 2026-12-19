/**
 * Multi-tenant configuration resolver.
 *
 * One Worker/one codebase serves every client. The inbound destination number
 * (Twilio `To`, Telnyx `to`, or the Agent DO name) selects a tenant row in D1.
 * Secrets such as calendar API keys are never stored in D1: the row stores a
 * binding reference, and the Worker resolves that reference from env at runtime.
 */

import { normalizeEmailAddress } from "./email.mjs";

function safeJson(value, fallback = null) {
  if (value == null) return fallback;
  if (typeof value === "object") return value;
  try { return JSON.parse(String(value)); } catch { return fallback; }
}

export function normalizePhoneNumber(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  if (raw.startsWith("+")) return `+${digits}`;
  return digits.length === 10 ? `+1${digits}` : `+${digits}`;
}

export function defaultTenant(env = {}, toNumber = "") {
  return {
    id: "default",
    slug: "default",
    name: "Default practice",
    toNumber,
    verticalId: env.DEFAULT_VERTICAL || "dental",
    tierId: env.DEFAULT_TIER || "starter",
    state: env.DEFAULT_STATE || "",
    businessName: null,
    businessHours: null,
    timezone: null,
    greetingOverride: null,
    promptOverride: null,
    aiDisclosurePolicy: env.AI_DISCLOSURE_POLICY || "always",
    aiDisclosureText: null,
    recordingEnabled: env.RECORDING_ENABLED !== "false",
    recordingConsentModel: env.RECORDING_CONSENT_MODEL || null,
    recordingDisclaimer: null,
    escalationWebhookUrl: env.ESCALATION_WEBHOOK_URL || null,
    calendarProvider: "generic",
    calendarApiKeyRef: "CALENDAR_API_KEY",
    source: "default",
  };
}

export function tenantFromRow(row = {}, source = "d1") {
  const config = safeJson(row.config_json, {}) || {};
  return {
    id: row.id,
    slug: row.slug || row.id,
    name: row.name || row.slug || row.id,
    toNumber: row.to_number || null,
    verticalId: row.vertical_id || config.verticalId || "dental",
    tierId: row.tier_id || config.tierId || "starter",
    state: row.state || config.state || "",
    businessName: row.business_name || config.businessName || null,
    businessHours: row.business_hours || config.businessHours || null,
    timezone: row.timezone || config.timezone || null,
    greetingOverride: row.greeting_override || config.greetingOverride || null,
    promptOverride: safeJson(row.prompt_override, config.promptOverride || null),
    aiDisclosurePolicy: row.ai_disclosure_policy || config.aiDisclosurePolicy || "always",
    aiDisclosureText: row.ai_disclosure_text || config.aiDisclosureText || null,
    recordingEnabled: row.recording_enabled === 0 || row.recording_enabled === false ? false : config.recordingEnabled !== false,
    recordingConsentModel: row.recording_consent_model || config.recordingConsentModel || null,
    recordingDisclaimer: row.recording_disclaimer || config.recordingDisclaimer || null,
    escalationWebhookUrl: row.escalation_webhook_url || config.escalationWebhookUrl || null,
    calendarProvider: row.calendar_provider || config.calendarProvider || "generic",
    calendarApiKeyRef: row.calendar_api_key_ref || config.calendarApiKeyRef || "CALENDAR_API_KEY",
    source,
  };
}

export function createTenantResolver(env = {}) {
  const cache = new Map();

  async function resolveByToNumber(toNumber) {
    const normalized = normalizePhoneNumber(toNumber);
    if (!normalized) return defaultTenant(env);
    if (cache.has(`phone:${normalized}`)) return cache.get(`phone:${normalized}`);
    if (!env.DB) {
      const fallback = { ...defaultTenant(env, normalized), source: "env-without-d1" };
      cache.set(`phone:${normalized}`, fallback);
      return fallback;
    }
    try {
      const { results } = await env.DB.prepare(`
        SELECT t.*, p.to_number
        FROM tenant_phone_numbers p
        JOIN tenants t ON t.id = p.tenant_id
        WHERE p.to_number = ? AND p.active = 1 AND t.active = 1
        LIMIT 1
      `).bind(normalized).all();
      const tenant = results?.length ? tenantFromRow(results[0]) : { ...defaultTenant(env, normalized), source: "d1-miss" };
      cache.set(`phone:${normalized}`, tenant);
      return tenant;
    } catch (error) {
      console.error(JSON.stringify({ event: "tenant_lookup_failed", reason: String(error?.message || error) }));
      return { ...defaultTenant(env, normalized), source: "d1-error" };
    }
  }

  async function resolveById(idOrSlug) {
    if (!idOrSlug || idOrSlug === "default") return defaultTenant(env);
    if (cache.has(`id:${idOrSlug}`)) return cache.get(`id:${idOrSlug}`);
    if (!env.DB) return defaultTenant(env);
    try {
      const { results } = await env.DB.prepare(
        "SELECT * FROM tenants WHERE (id = ? OR slug = ?) AND active = 1 LIMIT 1",
      ).bind(idOrSlug, idOrSlug).all();
      const tenant = results?.length ? tenantFromRow(results[0]) : { ...defaultTenant(env), source: "d1-miss" };
      cache.set(`id:${idOrSlug}`, tenant);
      return tenant;
    } catch (error) {
      console.error(JSON.stringify({ event: "tenant_id_lookup_failed", reason: String(error?.message || error) }));
      return defaultTenant(env);
    }
  }

  /** Inbound email selects the tenant by destination address, like To number for SMS. */
  async function resolveByEmail(email) {
    const normalized = normalizeEmailAddress(email);
    if (!normalized) return defaultTenant(env);
    if (cache.has(`email:${normalized}`)) return cache.get(`email:${normalized}`);
    if (!env.DB) {
      const fallback = { ...defaultTenant(env), source: "env-without-d1" };
      cache.set(`email:${normalized}`, fallback);
      return fallback;
    }
    try {
      const { results } = await env.DB.prepare(`
        SELECT t.*, e.email
        FROM tenant_email_addresses e
        JOIN tenants t ON t.id = e.tenant_id
        WHERE e.email = ? AND e.active = 1 AND t.active = 1
        LIMIT 1
      `).bind(normalized).all();
      const tenant = results?.length ? tenantFromRow(results[0]) : { ...defaultTenant(env), source: "d1-miss" };
      cache.set(`email:${normalized}`, tenant);
      return tenant;
    } catch (error) {
      console.error(JSON.stringify({ event: "tenant_email_lookup_failed", reason: String(error?.message || error) }));
      return { ...defaultTenant(env), source: "d1-error" };
    }
  }

  function clearCache() { cache.clear(); }

  return { resolveByToNumber, resolveById, resolveByEmail, clearCache, normalizePhoneNumber };
}

/** Never return secret values; expose only whether the bound secret exists. */
export function publicTenantConfig(tenant = {}, env = {}) {
  return {
    id: tenant.id || null,
    slug: tenant.slug || null,
    name: tenant.name || null,
    toNumber: tenant.toNumber || null,
    verticalId: tenant.verticalId || "dental",
    tierId: tenant.tierId || "starter",
    state: tenant.state || null,
    businessName: tenant.businessName || null,
    businessHours: tenant.businessHours || null,
    timezone: tenant.timezone || null,
    promptOverride: tenant.promptOverride || null,
    greetingOverride: tenant.greetingOverride || null,
    source: tenant.source || null,
    calendar: calendarCredentialStatus(tenant, env),
  };
}

export function calendarCredentialStatus(tenant = {}, env = {}) {
  const ref = tenant.calendarApiKeyRef || "CALENDAR_API_KEY";
  const value = env[ref] ?? env.SECRETS?.[ref] ?? null;
  return {
    provider: tenant.calendarProvider || "generic",
    ref,
    configured: Boolean(value),
    note: "D1 stores only the binding reference; the secret stays in Worker secrets.",
  };
}
