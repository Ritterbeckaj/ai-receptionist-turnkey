/**
 * Event, opt-out and webhook-idempotency store. Uses D1 when bound; otherwise
 * an in-process memory store plus a per-env WeakMap for webhook dedupe.
 * The demo intentionally never requires a database.
 */

import { normalizePhoneNumber } from "./tenants.mjs";
import { normalizeEmailAddress } from "./email.mjs";

const webhookDedupe = new WeakMap();

function randomId(prefix = "evt") {
  const suffix = globalThis.crypto?.randomUUID?.()
    || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${suffix}`;
}

/** One canonical timestamp format avoids mixed ISO/D1 datetime ordering. */
function eventTimestamp(value) {
  const date = new Date(value || Date.now());
  if (!Number.isFinite(date.getTime())) return eventTimestamp(Date.now());
  return date.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, "");
}

/** Queue jobs use camelCase; D1 columns are snake_case. Accept both at the boundary. */
export function normalizeEventRecord(event = {}) {
  return {
    ...event,
    tenant_id: event.tenant_id ?? event.tenantId ?? null,
    to_number: event.to_number ?? event.toNumber ?? null,
    session_id: event.session_id ?? event.sessionId ?? null,
    vertical: event.vertical ?? event.verticalId ?? "",
    tier: event.tier ?? event.tierId ?? "",
  };
}

export function createStore(env = {}) {
  const memory = [];
  const optOuts = new Set();
  const emailOptOuts = new Set();
  if (!webhookDedupe.has(env)) webhookDedupe.set(env, new Set());
  const webhookIds = webhookDedupe.get(env);

  async function add(event) {
    const normalized = normalizeEventRecord(event);
    const record = {
      ...normalized,
      id: normalized.id || randomId("evt"),
      created_at: eventTimestamp(normalized.created_at),
      ok: true,
    };
    memory.push(record);
    if (env.DB) {
      try {
        const result = await env.DB.prepare(
          "INSERT INTO events (id, created_at, type, channel, label, detail, vertical, tier, session_id, tenant_id, to_number) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
          .bind(
            record.id, record.created_at, record.type || "unknown", record.channel || "system",
            record.label || "", String(record.detail || ""), record.vertical || "", record.tier || "", record.session_id || "",
            record.tenant_id || "", record.to_number || "",
          )
          .run();
        if (result?.success === false) throw new Error(result.error || "D1 write rejected");
      } catch (error) {
        // The caller must see the failure so Queue retries and the DLQ still work.
        record.ok = false;
        console.error("D1 event write failed; keeping memory copy", error);
      }
    }
    return record;
  }

  async function list(limit = 200) {
    if (env.DB) {
      try {
        const { results } = await env.DB.prepare(
          "SELECT id, created_at, type, channel, label, detail, vertical, tier, session_id, tenant_id, to_number FROM events ORDER BY created_at DESC LIMIT ?",
        ).bind(limit).all();
        if (results?.length) return results;
      } catch (error) {
        console.error("D1 event read failed; using memory copy", error);
      }
    }
    return [...memory].reverse().slice(0, limit);
  }

  async function clear() {
    memory.length = 0;
    if (env.DB) {
      try {
        await env.DB.prepare("DELETE FROM events").run();
      } catch (error) {
        console.error("D1 event clear failed", error);
      }
    }
  }

  async function addOptOut(phone, source = "sms") {
    const normalized = normalizePhoneNumber(phone);
    if (!normalized) return { ok: false, reason: "missing_phone" };
    if (env.DB) {
      try {
        const written = await env.DB.prepare("INSERT OR IGNORE INTO opt_outs (phone, source) VALUES (?, ?)")
          .bind(normalized, String(source || "sms")).run();
        if (written && written.success === false) {
          return { ok: false, reason: "d1_write_rejected" };
        }
      } catch (error) {
        console.error("D1 opt-out write failed; refusing memory-only opt-out", error);
        return { ok: false, reason: "d1_write_failed" };
      }
    }
    optOuts.add(normalized);
    return { ok: true, phone: normalized, mode: env.DB ? "d1" : "memory" };
  }

  async function isOptedOut(phone) {
    const normalized = normalizePhoneNumber(phone);
    if (!normalized) return false;
    if (optOuts.has(normalized)) return true;
    if (env.DB) {
      try {
        const { results } = await env.DB.prepare(
          "SELECT phone FROM opt_outs WHERE phone = ? LIMIT 1",
        ).bind(normalized).all();
        if (results?.length) {
          optOuts.add(normalized);
          return true;
        }
      } catch (error) {
        console.error("D1 opt-out read failed; suppressing SMS fail-closed", error);
        return true;
      }
    }
    return false;
  }

  async function recordWebhook(provider, deliveryId) {
    const id = String(deliveryId || "");
    if (!id) return true;
    const key = `${String(provider || "unknown")}:${id}`;
    if (webhookIds.has(key)) return false;
    if (env.DB) {
      try {
        // INSERT is the atomic arbiter: a concurrent winner returns changes=0.
        const result = await env.DB.prepare(
          "INSERT OR IGNORE INTO webhook_deliveries (id, provider, received_at) VALUES (?, ?, ?)",
        ).bind(key, String(provider || "unknown"), eventTimestamp(Date.now())).run();
        if (result?.changes === 0) {
          webhookIds.add(key);
          return false;
        }
        if (result?.success === false) throw new Error(result.error || "D1 insert rejected");
      } catch (error) {
        // Fail closed: a second provider delivery is safer than a duplicate side effect.
        console.error("D1 webhook dedupe write failed; rejecting delivery", error);
        return false;
      }
    }
    webhookIds.add(key);
    return true;
  }

  /** Email opt-outs mirror the SMS contract: D1 is authoritative, memory is a cache. */
  async function addEmailOptOut(email, source = "email") {
    const normalized = normalizeEmailAddress(email);
    if (!normalized) return { ok: false, reason: "missing_email" };
    if (env.DB) {
      try {
        const written = await env.DB.prepare("INSERT OR IGNORE INTO email_opt_outs (email, source) VALUES (?, ?)")
          .bind(normalized, String(source || "email")).run();
        if (written && written.success === false) return { ok: false, reason: "d1_write_rejected" };
      } catch (error) {
        console.error("D1 email opt-out write failed; refusing memory-only opt-out", error);
        return { ok: false, reason: "d1_write_failed" };
      }
    }
    emailOptOuts.add(normalized);
    return { ok: true, email: normalized, mode: env.DB ? "d1" : "memory" };
  }

  async function isEmailOptedOut(email) {
    const normalized = normalizeEmailAddress(email);
    if (!normalized) return false;
    const candidates = [normalized];
    const at = normalized.indexOf("@");
    const base = `${normalized.slice(0, at).replace(/\+.*$/, "")}${normalized.slice(at)}`;
    if (base !== normalized) candidates.push(base);
    if (candidates.some((item) => emailOptOuts.has(item))) return true;
    if (env.DB) {
      for (const candidate of candidates) {
        try {
          const { results } = await env.DB.prepare("SELECT email FROM email_opt_outs WHERE email = ? LIMIT 1")
            .bind(candidate).all();
          if (results?.length) {
            emailOptOuts.add(candidate);
            return true;
          }
        } catch (error) {
          console.error("D1 email opt-out read failed; suppressing email fail-closed", error);
          return true;
        }
      }
    }
    return false;
  }

  return { add, list, clear, addOptOut, isOptedOut, addEmailOptOut, isEmailOptedOut, recordWebhook };
}
