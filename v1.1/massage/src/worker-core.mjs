/**
 * Provider-neutral Worker core.
 *
 * Cloudflare-only imports (Agents SDK, Twilio/Telnyx adapters) are injected by
 * src/worker.mjs. This keeps the HTTP contract, multi-tenant resolution and
 * compliance paths testable under plain Node while the deployed Worker still
 * uses the official SDKs.
 */

import { createService } from "./service.mjs";
import {
  createTenantResolver,
  normalizePhoneNumber,
  publicTenantConfig,
} from "./tenants.mjs";
import { complianceForTenant } from "./compliance.mjs";
import { agentCatalog } from "./agent-meta.mjs";
import { integrationMatrix } from "./architecture.mjs";
import { TIERS, pricingSummary } from "./tiers.mjs";
import { verticalList } from "./verticals.mjs";
import { isOptOut } from "./receptionist.mjs";
import {
  escapeXml,
  safeEqual,
  verifySharedToken,
  verifyTelnyxSignature,
  verifyTwilioSignature,
} from "./integrations.mjs";
import { authenticationVerdict, emailDedupeKey, emailProvider, normalizeEmailAddress, parseInboundEmail } from "./email.mjs";

export const VERSION = "1.2.0";

function corsHeaders(request, env) {
  const allowed = env.ALLOWED_ORIGIN || "*";
  return {
    "access-control-allow-origin": allowed,
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type,x-admin-token,x-voice-token,x-webhook-token,x-tenant-id,telnyx-signature-ed25519,telnyx-timestamp",
    "access-control-max-age": "86400",
    "x-product": "ai-receptionist",
    "x-version": VERSION,
  };
}

function withCors(response, request, env) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders(request, env))) headers.set(key, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

async function readJson(request) {
  const raw = await request.text();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return { __invalidJson: true, raw: raw.slice(0, 500) };
  }
}

function log(env, event, detail = {}) {
  console.log(JSON.stringify({ product: "ai-receptionist", version: VERSION, event, ...detail }));
}

function requestId() {
  return globalThis.crypto?.randomUUID?.() || `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function redactTenant(tenant) {
  if (!tenant) return null;
  return {
    id: tenant.id, slug: tenant.slug, name: tenant.name, toNumber: tenant.toNumber,
    verticalId: tenant.verticalId, tierId: tenant.tierId, businessName: tenant.businessName,
    timezone: tenant.timezone, source: tenant.source,
  };
}

function adminAuthorized(request, env) {
  if (env.ALLOW_UNAUTHENTICATED_ADMIN === "true") return true;
  if (!env.ADMIN_TOKEN) return false;
  const header = request.headers.get("x-admin-token") || "";
  const query = new URL(request.url).searchParams.get("token") || "";
  return safeEqual(header || query, env.ADMIN_TOKEN);
}

function liveSideEffectsConfigured(env) {
  return Boolean(
    env.TWILIO_ACCOUNT_SID || env.TELNYX_API_KEY || env.CRM_WEBHOOK_URL
    || env.EMAIL_WEBHOOK_URL || env.CALENDAR_WEBHOOK_URL || env.ESCALATION_WEBHOOK_URL,
  ) || emailProvider(env) !== "dry-run";
}

function sideEffectsAuthorized(request, env) {
  return !liveSideEffectsConfigured(env) || adminAuthorized(request, env);
}

function unauthorizedForLiveSideEffects(request, env) {
  if (sideEffectsAuthorized(request, env)) return null;
  return withCors(json({
    error: "unauthorized",
    reason: "live_side_effects_require_admin",
  }, 401), request, env);
}

async function twiml(text) {
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escapeXml(String(text).slice(0, 1500))}</Message></Response>`,
    { status: 200, headers: { "content-type": "application/xml; charset=utf-8" } },
  );
}

export function routeMap() {
  return [
    "GET  /api/health", "GET  /api/verticals", "GET  /api/tiers",
    "GET  /api/integrations", "GET  /api/tenants/resolve", "GET  /api/events", "GET  /api/demo", "GET  /api/specialty",
    "POST /api/chat", "POST /api/missed-call", "POST /api/call-summary",
    "POST /api/routing", "POST /api/demo/seed", "POST /api/admin/clear",
    "POST /api/telnyx/token", "POST /webhooks/twilio/sms",
    "POST /webhooks/telnyx/sms", "POST /webhooks/generic",
    "POST /webhooks/email/inbound", "EMAIL /email (Cloudflare Email Routing)",
    "GET  /twilio/voice?To=<E.164>", "POST|GET /agents/RECEPTIONIST/*", "GET /agents/PHONE_RECEPTIONIST/<To>",
  ];
}

function telnyxToNumber(payload = {}) {
  const to = payload.to;
  if (Array.isArray(to)) return to[0]?.phone_number || to[0] || "";
  if (typeof to === "object") return to.phone_number || "";
  return to || "";
}

export default {
  async fetch(request, env, ctx, hooks = {}) {
    const url = new URL(request.url);
    const path = url.pathname;
    const tenantResolver = hooks.tenantResolver || createTenantResolver(env);
    const service = createService(env, {
      tenantResolver,
      phrase: hooks.phrase,
      decide: hooks.decide,
      specialtyHooks: hooks.specialty,
    });

    try {
      if (request.method === "OPTIONS") return withCors(new Response(null, { status: 204 }), request, env);

      if (path === "/api/health" && request.method === "GET") {
        return withCors(json({
          ok: true,
          version: VERSION,
          deployment: "cloudflare-workers",
          multiTenant: true,
          routes: routeMap(),
          verticals: verticalList().map((item) => item.id),
          tiers: TIERS.map((tier) => tier.id),
          agents: hooks.agentCatalog ? hooks.agentCatalog() : agentCatalog(),
          specialty: hooks.specialtyStatus ? hooks.specialtyStatus() : null,
          integrations: integrationMatrix().capabilities,
          time: new Date().toISOString(),
        }), request, env);
      }

      if (path === "/api/verticals" && request.method === "GET") {
        return withCors(json({ verticals: verticalList() }), request, env);
      }

      if (path === "/api/tiers" && request.method === "GET") {
        return withCors(json({ tiers: pricingSummary(), full: TIERS }), request, env);
      }

      if (path === "/api/integrations" && request.method === "GET") {
        return withCors(json(integrationMatrix()), request, env);
      }

      if (path === "/api/tenants/resolve" && (request.method === "GET" || request.method === "POST")) {
        if (!adminAuthorized(request, env)) return withCors(json({ error: "unauthorized" }, 401), request, env);
        const input = request.method === "POST" ? await readJson(request) : {};
        if (input.__invalidJson) return withCors(json({ error: "invalid_json" }, 400), request, env);
        const toNumber = input.toNumber || input.to || url.searchParams.get("toNumber") || url.searchParams.get("to");
        const tenantId = input.tenantId || input.tenantSlug || url.searchParams.get("tenantId") || url.searchParams.get("tenant");
        const tenant = toNumber
          ? await tenantResolver.resolveByToNumber(toNumber)
          : await tenantResolver.resolveById(tenantId);
        return withCors(json({
          requestedTo: toNumber ? normalizePhoneNumber(toNumber) : null,
          normalizedTo: normalizePhoneNumber(toNumber || tenant.toNumber || ""),
          tenant: publicTenantConfig(tenant, env),
          compliance: complianceForTenant(tenant),
        }), request, env);
      }

      if (path === "/api/events" && request.method === "GET") {
        if (!adminAuthorized(request, env)) return withCors(json({ error: "unauthorized" }, 401), request, env);
        const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 200, 1), 1000);
        const tenantId = url.searchParams.get("tenantId");
        let events = await service.events(limit);
        if (tenantId) events = events.filter((event) => event.tenant_id === tenantId || event.tenant === tenantId);
        return withCors(json({ tenantId: tenantId || null, events }), request, env);
      }

      if (path === "/api/demo" && request.method === "GET") {
        return withCors(json({
          trojanHorse: true,
          pitch: "The demo answers like a receptionist, then reveals the back-office work it already performed.",
          reveal: ["lead captured", "CRM payload", "booking hold", "call summary", "SMS dry-run", "tier gate", "tenant resolved", "compliance greeting"],
          run: ["GET /api/tenants/resolve?to=+14155550100", "POST /api/demo/seed", "GET /api/events"],
        }), request, env);
      }

      if (path === "/api/specialty" && request.method === "GET") {
        if (!hooks.specialtyStatus) return withCors(json({ error: "specialty_unavailable" }, 501), request, env);
        return withCors(json(hooks.specialtyStatus()), request, env);
      }

      if (path === "/api/chat" && request.method === "POST") {
        const denied = unauthorizedForLiveSideEffects(request, env);
        if (denied) return denied;
        const { tenant: _rawTenant, ...body } = await readJson(request);
        if (body.__invalidJson) return withCors(json({ error: "invalid_json" }, 400), request, env);
        const result = await service.chat({ ...body, sideEffectsAllowed: sideEffectsAuthorized(request, env) });
        log(env, "chat", {
          intent: result.intent,
          vertical: result.context.verticalId,
          tier: result.context.tierId,
          tenant: result.context.tenant?.id || "default",
          to: result.context.toNumber,
          jobs: result.jobs.length,
        });
        return withCors(json({
          ...result,
          context: { ...result.context, tenant: redactTenant(result.context.tenant) },
        }), request, env);
      }

      if (path === "/api/missed-call" && request.method === "POST") {
        const denied = unauthorizedForLiveSideEffects(request, env);
        if (denied) return denied;
        const body = await readJson(request);
        if (body.__invalidJson) return withCors(json({ error: "invalid_json" }, 400), request, env);
        const result = await service.missedCall({ ...body, sideEffectsAllowed: sideEffectsAuthorized(request, env) });
        log(env, "missed_call", { sent: result.sent, tier: result.context.tierId, tenant: result.context.tenant?.id || "default", jobs: result.jobs.length });
        return withCors(json(result), request, env);
      }

      if (path === "/api/call-summary" && request.method === "POST") {
        const denied = unauthorizedForLiveSideEffects(request, env);
        if (denied) return denied;
        const body = await readJson(request);
        if (body.__invalidJson) return withCors(json({ error: "invalid_json" }, 400), request, env);
        const result = await service.callSummary({ ...body, sideEffectsAllowed: sideEffectsAuthorized(request, env) });
        log(env, "call_summary", { id: result.summary.id, reason: result.summary.reason, tenant: result.context.tenant?.id || "default" });
        return withCors(json(result), request, env);
      }

      if (path === "/api/routing" && request.method === "POST") {
        const denied = unauthorizedForLiveSideEffects(request, env);
        if (denied) return denied;
        const body = await readJson(request);
        if (body.__invalidJson) return withCors(json({ error: "invalid_json" }, 400), request, env);
        const result = await service.routing({ ...body, sideEffectsAllowed: sideEffectsAuthorized(request, env) });
        log(env, "routing", { allowed: result.allowed, staff: result.staff?.id || null, tenant: result.context.tenant?.id || "default" });
        return withCors(json(result), request, env);
      }

      if (path === "/api/demo/seed" && request.method === "POST") {
        const denied = unauthorizedForLiveSideEffects(request, env);
        if (denied) return denied;
        const body = await readJson(request);
        if (body.__invalidJson) return withCors(json({ error: "invalid_json" }, 400), request, env);
        const meta = hooks.specialtyStatus ? hooks.specialtyStatus() : null;
        const fallbackSeed = [
          { message: "Hi, do you take insurance and can I book a cleaning tomorrow at 10am?", intent: "faq/booking" },
          { message: "My name is Jordan Lee, call me at 512-555-0199", intent: "lead" },
          { message: "I have swelling and a fever, can you help?", intent: "emergency" },
        ];
        const seed = (meta?.scenarios?.length ? meta.scenarios : fallbackSeed).map((item) => ({
          ...item,
          intent: item.expectIntent || item.intent,
        }));
        const turns = [];
        for (const item of seed) {
          turns.push(await service.chat({
            ...item,
            now: item.at || undefined,
            toNumber: body.toNumber || env.DEFAULT_TO_NUMBER,
            tenantId: body.tenantId,
            tierId: body.tierId || meta?.defaultTier || undefined,
            sideEffectsAllowed: sideEffectsAuthorized(request, env),
            sessionId: body.sessionId || "seed-demo",
          }));
        }
        return withCors(json({
          seeded: turns.length,
          specialty: meta,
          turns: turns.map((turn) => ({
            intent: turn.intent,
            text: turn.text,
            greeting: turn.greeting,
            tenant: turn.context.tenant?.id || "default",
            compliance: turn.compliance,
            events: turn.events.map((event) => event.type),
            jobs: turn.jobs.map((job) => job.kind),
          })),
          events: await service.events(50),
        }), request, env);
      }

      if (path === "/api/admin/clear" && request.method === "POST") {
        if (!adminAuthorized(request, env)) return withCors(json({ error: "unauthorized" }, 401), request, env);
        await service.clear();
        return withCors(json({ ok: true, cleared: true }), request, env);
      }

      if (path === "/api/telnyx/token" && request.method === "POST") {
        if (!env.TELNYX_API_KEY || !env.TELNYX_CREDENTIAL_CONNECTION_ID) {
          return withCors(json({ error: "telnyx_not_configured", mode: "dry-run" }, 503), request, env);
        }
        if (!adminAuthorized(request, env)) return withCors(json({ error: "unauthorized" }, 401), request, env);
        if (!hooks.telnyxToken) return withCors(json({ error: "telnyx_adapter_unavailable" }, 501), request, env);
        return withCors(await hooks.telnyxToken(request, env), request, env);
      }

      if (path === "/webhooks/twilio/sms" && request.method === "POST") {
        const raw = await request.text();
        const params = new URLSearchParams(raw);
        const signature = request.headers.get("x-twilio-signature") || "";
        const verified = await verifyTwilioSignature(url.toString(), params, signature, env.TWILIO_AUTH_TOKEN);
        if (!verified) return withCors(json({ error: "invalid_signature" }, 403), request, env);
        const deliveryId = params.get("MessageSid") || "";
        if (!await service.store.recordWebhook("twilio", deliveryId)) return twiml("");
        const from = params.get("From") || "";
        const to = params.get("To") || "";
        const body = params.get("Body") || "";
        if (isOptOut(body)) {
          const optOut = await service.store.addOptOut(from, "twilio-webhook");
          if (!optOut.ok) log(env, "opt_out_write_failed", { reason: optOut.reason || "unknown", from: normalizePhoneNumber(from) });
          await service.store.add({ type: "opt_out", channel: "sms", label: "SMS opt-out honored", detail: from, session_id: from, to_number: normalizePhoneNumber(to) });
          return optOut.ok
            ? twiml("You are opted out. No further automated texts will be sent.")
            : twiml("We could not process your opt-out automatically. Please call the office and we will remove your number.");
        }
        const result = await service.chat({ message: body, phone: from, toNumber: to, sessionId: `sms-${from}` });
        return twiml(result.text);
      }

      if (path === "/webhooks/telnyx/sms" && request.method === "POST") {
        const raw = await request.text();
        const signature = request.headers.get("telnyx-signature-ed25519") || "";
        const timestamp = request.headers.get("telnyx-timestamp") || "";
        const verified = env.TELNYX_PUBLIC_KEY
          ? await verifyTelnyxSignature(raw, signature, timestamp, env.TELNYX_PUBLIC_KEY)
          : verifySharedToken(request, env.WEBHOOK_TOKEN);
        if (!verified) return withCors(json({ error: "invalid_signature" }, 403), request, env);
        let body;
        try {
          body = JSON.parse(raw || "{}");
        } catch {
          return withCors(json({ error: "invalid_json" }, 400), request, env);
        }
        if (body === null || Array.isArray(body) || typeof body !== "object") {
          return withCors(json({ error: "invalid_json" }, 400), request, env);
        }
        const payload = body.data?.payload || {};
        const deliveryId = payload.id || body.data?.id || "";
        if (!await service.store.recordWebhook("telnyx", deliveryId)) {
          return withCors(json({ ok: true, duplicate: true }), request, env);
        }
        const from = payload.from?.phone_number || payload.from || "";
        const to = telnyxToNumber(payload);
        const text = payload.text || "";
        if (isOptOut(text)) {
          const optOut = await service.store.addOptOut(from, "telnyx-webhook");
          if (!optOut.ok) {
            log(env, "opt_out_write_failed", { reason: optOut.reason || "unknown", from: normalizePhoneNumber(from) });
            await service.store.add({ type: "opt_out", channel: "sms", label: "SMS opt-out honored", detail: String(from), session_id: String(from), to_number: normalizePhoneNumber(to) });
            // 5xx so the carrier retries the delivery instead of losing the opt-out.
            return withCors(json({ error: "opt_out_write_failed" }, 500), request, env);
          }
          await service.store.add({ type: "opt_out", channel: "sms", label: "SMS opt-out honored", detail: String(from), session_id: String(from), to_number: normalizePhoneNumber(to) });
          return withCors(json({ ok: true, optedOut: true }), request, env);
        }
        const result = await service.chat({ message: text, phone: from, toNumber: to, sessionId: `sms-${from}` });
        return withCors(json({ ok: true, tenant: result.context.tenant?.id || "default", greeting: result.greeting, text: result.text, jobs: result.jobs }), request, env);
      }

      if (path === "/webhooks/generic" && request.method === "POST") {
        if (!verifySharedToken(request, env.WEBHOOK_TOKEN)) return withCors(json({ error: "unauthorized" }, 401), request, env);
        const body = await readJson(request);
        const saved = await service.store.add({
          type: "webhook",
          channel: "system",
          label: "Generic webhook received",
          detail: JSON.stringify(body).slice(0, 2000),
          tenant_id: body.tenantId || null,
        });
        return withCors(json({ ok: true, event: saved }), request, env);
      }

      if (path === "/webhooks/email/inbound" && request.method === "POST") {
        if (!verifySharedToken(request, env.WEBHOOK_TOKEN)) return withCors(json({ error: "unauthorized" }, 401), request, env);
        const body = await readJson(request);
        if (body.__invalidJson) return withCors(json({ error: "invalid_json" }, 400), request, env);
        const from = normalizeEmailAddress(body.from);
        const to = normalizeEmailAddress(body.to);
        if (!from) return withCors(json({ error: "missing_from" }, 400), request, env);
        const dedupeId = emailDedupeKey({ from, subject: body.subject, text: body.text, messageId: body.messageId });
        if (!await service.store.recordWebhook("email", dedupeId)) {
          return withCors(json({ ok: true, duplicate: true }), request, env);
        }
        const result = await service.emailInbound({
          from, to,
          subject: body.subject, text: body.text, html: body.html, messageId: body.messageId,
          tenantId: body.tenantId, toNumber: body.toNumber, tierId: body.tierId,
          autoSubmitted: body.autoSubmitted === true,
          deliver: body.deliver !== false,
          sideEffectsAllowed: sideEffectsAuthorized(request, env),
        });
        log(env, "inbound_email_webhook", {
          from, to, replied: result.replied, reason: result.reason || null, mode: result.delivery?.mode || null,
        });
        return withCors(json({
          ok: true,
          replied: result.replied,
          reason: result.reason || null,
          intent: result.result?.intent || null,
          delivery: result.delivery
            ? { ok: result.delivery.ok, mode: result.delivery.mode, provider: result.delivery.provider || null }
            : null,
        }), request, env);
      }

      if (path === "/twilio/voice") {
        // WebSocket upgrades must not have CORS response headers injected.
        if (!hooks.twilioVoice) return new Response("Twilio voice adapter unavailable", { status: 501 });
        const candidate = normalizePhoneNumber(
          url.searchParams.get("To") || url.searchParams.get("Called") || request.headers.get("x-twilio-called") || "",
        );
        if (!candidate) return new Response("Missing voice target", { status: 400 });
        if (env.TWILIO_AUTH_TOKEN) {
          const signature = request.headers.get("x-twilio-signature") || "";
          const signedUrl = await verifyTwilioSignature(url.toString(), {}, signature, env.TWILIO_AUTH_TOKEN);
          const signedParams = await verifyTwilioSignature(`${url.origin}${url.pathname}`, url.searchParams, signature, env.TWILIO_AUTH_TOKEN);
          if (!signedUrl && !signedParams) return new Response("Invalid signature", { status: 403 });
        } else if (env.VOICE_UPGRADE_TOKEN) {
          const supplied = request.headers.get("x-voice-token") || url.searchParams.get("voiceToken") || "";
          if (!safeEqual(supplied, env.VOICE_UPGRADE_TOKEN)) return new Response("Unauthorized", { status: 401 });
        } else if (env.ALLOW_UNAUTHENTICATED_ADMIN !== "true") {
          return new Response("Voice upgrade not configured", { status: 401 });
        }
        const tenant = await tenantResolver.resolveByToNumber(candidate);
        if (env.DB && tenant.source === "d1-miss") return new Response("Unknown voice target", { status: 403 });
        return hooks.twilioVoice(request, env, { to: tenant.toNumber || candidate });
      }

      if (path.startsWith("/agents/")) {
        if (!hooks.routeAgent) return withCors(json({ error: "agent_router_unavailable" }, 501), request, env);
        const response = await hooks.routeAgent(request, env);
        if (response) return withCors(response, request, env);
      }

      if (env.ASSETS) {
        const assetResponse = await env.ASSETS.fetch(request);
        if (assetResponse.status !== 404) return withCors(assetResponse, request, env);
        const apiPath = path.startsWith("/api/") || path.startsWith("/webhooks/") || path.startsWith("/agents/") || path.startsWith("/twilio/");
        if (!path.includes(".") && !apiPath) {
          const rootRequest = new Request(new URL("/", request.url), request);
          return withCors(await env.ASSETS.fetch(rootRequest), request, env);
        }
      }

      return withCors(json({ error: "not_found", path, routes: routeMap() }, 404), request, env);
    } catch (error) {
      const id = requestId();
      log(env, "request_error", { requestId: id, path, method: request.method, reason: String(error?.message || error) });
      return withCors(json({ error: "internal_error", requestId: id }, 500), request, env);
    }
  },

  async queue(batch, env) {
    const service = createService(env);
    const maxRetries = Number(env.QUEUE_MAX_RETRIES || 5);
    const exhausted = (message) => Number(message.attempts || 0) >= maxRetries;
    for (const message of batch.messages) {
      const terminal = async (reason) => {
        await service.store.add({
          type: "queue_failure", channel: "system", label: "Side effect moved to DLQ",
          detail: JSON.stringify({ reason, kind: message.body?.kind || message.body?.type, tenantId: message.body?.payload?.tenantId || null }),
          tenant_id: message.body?.payload?.tenantId || null,
        });
        message.ack();
      };
      try {
        const result = await service.dispatch(message.body);
        log(env, "queue_job", { kind: message.body?.kind || message.body?.type, tenant: message.body?.payload?.tenantId || null, mode: result.mode, ok: result.ok });
        if (result?.ok === false) {
          if (exhausted(message)) await terminal("delivery_failed");
          else message.retry();
        } else message.ack();
      } catch (error) {
        log(env, "queue_retry", { kind: message.body?.kind || message.body?.type, reason: String(error?.message || error) });
        if (exhausted(message)) await terminal(String(error?.message || error));
        else message.retry();
      }
    }
  },

  /**
   * Cloudflare Email Routing entrypoint. The deploy config wires
   * `email(message, env, ctx)`. Raw MIME in, one threaded reply out.
   */
  async email(message, env, ctx, hooks = {}) {
    const service = createService(env, {
      tenantResolver: hooks.tenantResolver || createTenantResolver(env),
      specialtyHooks: hooks.specialty,
    });
    const raw = await new Response(message.raw).text();
    const parsed = parseInboundEmail(raw);
    // Envelope recipient is authoritative; the To header is sender-asserted.
    const from = parsed.from || normalizeEmailAddress(message.from);
    const to = normalizeEmailAddress(message.to) || parsed.to;

    if (authenticationVerdict(message.headers) === "fail") {
      log(env, "inbound_email_skipped", { reason: "authentication_failed", from });
      return { ok: true, skipped: "authentication_failed" };
    }
    if (!from) {
      log(env, "inbound_email_skipped", { reason: "missing_sender" });
      return { ok: true, skipped: "missing_sender" };
    }
    if (parsed.autoSubmitted) {
      log(env, "inbound_email_skipped", { reason: "auto_submitted", from });
      return { ok: true, skipped: "auto_submitted" };
    }
    const dedupeId = emailDedupeKey({ from, subject: parsed.subject, text: parsed.text, messageId: parsed.messageId });
    if (!await service.store.recordWebhook("email", dedupeId)) {
      log(env, "inbound_email_duplicate", { from });
      return { ok: true, skipped: "duplicate" };
    }
    const result = await service.emailInbound({
      from, to,
      subject: parsed.subject, text: parsed.text, html: parsed.html, messageId: parsed.messageId,
      autoSubmitted: parsed.autoSubmitted,
      sideEffectsAllowed: true,
    });
    log(env, "inbound_email", {
      from, to,
      intent: result.result?.intent || null,
      replied: result.replied,
      reason: result.reason || null,
      mode: result.delivery?.mode || null,
    });
    return {
      ok: true,
      replied: result.replied,
      reason: result.reason || null,
      delivery: result.delivery?.mode || null,
    };
  },
};
