/**
 * Deterministic verification suite for the AI Receptionist service.
 * Node-safe: imports only the provider-neutral core, never cloudflare: modules.
 * Cloudflare entrypoints are verified by static assertions plus wrangler dry-run.
 * Run: npm test
 */
import assert from "node:assert/strict";
import { createHmac, generateKeyPairSync, sign } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";

import { FEATURES, TIERS, featureGate, hasFeature, pricingSummary, resolveTier } from "../src/tiers.mjs";
import { VERTICALS, resolveVertical, verticalList } from "../src/verticals.mjs";
import {
  answer, crmSyncPayload, createCallSummary, composeFollowUp,
  detectIntent, handleMissedCall, isOptOut,
} from "../src/receptionist.mjs";
import { routeInquiry, locationList } from "../src/routing.mjs";
import {
  deliverEscalation, deliverSms, providerStatus, safeEqual, safeWebhookUrl,
  verifySharedToken, verifyStripeSignature, verifyTelnyxSignature, verifyTwilioSignature,
} from "../src/integrations.mjs";
import { createStore, normalizeEventRecord } from "../src/store.mjs";
import { createService } from "../src/service.mjs";
import { integrationMatrix } from "../src/architecture.mjs";
import { buildAgentSystemPrompt, buildGroundedMessage } from "../src/prompt.mjs";
import { agentCatalog } from "../src/agent-meta.mjs";
import core, { VERSION, routeMap } from "../src/worker-core.mjs";
import {
  createTenantResolver, normalizePhoneNumber, publicTenantConfig,
  defaultTenant, tenantFromRow, calendarCredentialStatus,
} from "../src/tenants.mjs";
import {
  ALL_PARTY_JURISDICTIONS, AI_DISCLOSURE_JURISDICTIONS, complianceForTenant,
  applyRecordingConsent, composeGreeting, evaluateRecordingConsent, complianceEvents,
  consentFilteredJobs, normalizeJurisdiction,
} from "../src/compliance.mjs";
import { timeWindow, withVoiceOptOut } from "../src/specialty-core.mjs";
import { applyTierGate, runRules } from "../src/specialty-core.mjs";
import { decide as specialtyDecide, SPECIALTY } from "../src/specialty.mjs";
import {
  authenticationVerdict, buildMimeMessage, decodeEncodedWords, deliverEmail, emailDedupeKey, emailProvider, emailProviderStatus,
  encodeHeaderValue, formatAddressHeader, isEmailOptOut, normalizeEmailAddress, parseInboundEmail, renderEmail, stripQuotedReply,
} from "../src/email.mjs";

let passed = 0;
const failures = [];
// Serialize async checks so the final summary sees every result and log lines
// stay in declaration order.
let asyncChain = Promise.resolve();

function check(name, fn) {
  try {
    const result = fn();
    if (result && typeof result.then === "function") {
      throw new Error("async test passed to sync check(); use acheck()");
    }
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (error) {
    failures.push({ name, error });
    console.error(`FAIL  ${name}: ${error.message}`);
  }
}

function acheck(name, fn) {
  asyncChain = asyncChain.then(async () => {
    try {
      await fn();
      passed += 1;
      console.log(`  ok  ${name}`);
    } catch (error) {
      failures.push({ name, error });
      console.error(`FAIL  ${name}: ${error.message}`);
    }
  });
  return asyncChain;
}

/** Minimal D1 double: enough to prove To-number -> tenant lookup behavior. */
function fakeD1(rows = {}) {
  return {
    prepare(sql) {
      return {
        bind() {
          return {
            async all() {
              const key = sql.includes("tenant_phone_numbers") ? "phone" : "id";
              return { results: rows[key] || [] };
            },
            async run() { return { success: true }; },
          };
        },
      };
    },
  };
}

/** D1 double that records SQL and bind parameters for integrity assertions. */
function recordingD1() {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...params) {
          calls.push({ sql, params });
          return {
            async all() { return { results: [] }; },
            async run() { return { success: true }; },
          };
        },
      };
    },
  };
}

/** D1 double with persistent webhook rows, used to simulate a fresh isolate. */
function dedupeD1() {
  const rows = new Map();
  return {
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async all() {
              if (sql.includes("webhook_deliveries") && sql.startsWith("SELECT")) {
                return { results: rows.has(params[0]) ? [{ id: params[0] }] : [] };
              }
              return { results: [] };
            },
            async run() {
              if (sql.includes("INSERT OR IGNORE INTO webhook_deliveries")) {
                if (rows.has(params[0])) return { success: true, changes: 0 };
                rows.set(params[0], { provider: params[1] });
                return { success: true, changes: 1 };
              }
              return { success: true, changes: 1 };
            },
          };
        },
      };
    },
  };
}

const TENANT_ROW = {
  id: "t_bright",
  slug: "bright-smile",
  name: "Bright Smile Dental",
  to_number: "+14155550100",
  vertical_id: "dental",
  tier_id: "pro",
  state: "CA",
  business_name: "Bright Smile Dental",
  business_hours: "Mon-Fri 08:00-17:00",
  timezone: "America/Los_Angeles",
  greeting_override: "Hi, this is the A.I. front desk for Bright Smile Dental.",
  prompt_override: JSON.stringify({ rules: "Always confirm insurance before quoting prices." }),
  ai_disclosure_policy: "always",
  recording_enabled: 1,
  recording_consent_model: "all_party",
  calendar_provider: "google",
  calendar_api_key_ref: "BRIGHT_CALENDAR_KEY",
  active: 1,
};

console.log("AI Receptionist verification suite v1.2.0\n");

console.log("[tiers]");
check("pricing tiers match requested service prices", () => {
  assert.deepEqual(pricingSummary().map((tier) => tier.id), ["starter", "pro", "custom"]);
  assert.equal(TIERS[0].setup.min, 250); assert.equal(TIERS[0].setup.max, 500);
  assert.equal(TIERS[0].retainer.min, 99); assert.equal(TIERS[0].retainer.max, 150);
  assert.equal(TIERS[1].setup.min, 500); assert.equal(TIERS[1].setup.max, 1000);
  assert.equal(TIERS[1].retainer.min, 250); assert.equal(TIERS[1].retainer.max, 400);
  assert.equal(TIERS[2].setup.min, 1500); assert.equal(TIERS[2].setup.max, null);
  assert.equal(TIERS[2].retainer.min, 500); assert.equal(TIERS[2].retainer.max, null);
});
check("feature gates include Starter, Pro and Custom capabilities", () => {
  assert.equal(FEATURES.length, 14);
  assert.equal(hasFeature("starter", "live_booking"), false);
  assert.equal(hasFeature("pro", "live_booking"), true);
  assert.equal(hasFeature("pro", "multi_location"), false);
  assert.equal(hasFeature("custom", "multi_location"), true);
  assert.match(featureGate("starter", "crm_sync").message, /not in the Starter package/);
  assert.equal(resolveTier("unknown").id, "starter");
});

console.log("[verticals]");
check("five vertical packs with unique compliance facts", () => {
  assert.deepEqual(Object.keys(VERTICALS), ["dental", "chiropractic", "veterinary", "massage", "wellness"]);
  assert.equal(verticalList().length, 5);
  const complianceFacts = Object.values(VERTICALS).map((vertical) => vertical.compliance);
  assert.equal(new Set(complianceFacts).size, complianceFacts.length, "compliance facts must be unique per vertical");
  for (const vertical of Object.values(VERTICALS)) {
    assert.ok(vertical.services.length >= 4);
    assert.ok(vertical.faq.length >= 4);
    assert.ok(vertical.greeting.includes("A.I."));
    assert.ok(vertical.compliance.length > 10);
    assert.ok(vertical.sms.includes("STOP"));
  }
  assert.equal(resolveVertical("unknown").id, "dental");
});

console.log("[receptionist core]");
check("intent detection covers commercial and safety paths", () => {
  assert.equal(detectIntent("STOP").intent, "opt_out");
  assert.equal(isOptOut(" stop "), true);
  assert.equal(detectIntent("I cannot breathe").intent, "emergency");
  assert.equal(detectIntent("Can I speak to a human?").intent, "human");
  assert.equal(detectIntent("I missed your call").intent, "callback");
  assert.equal(detectIntent("Book an appointment tomorrow").intent, "booking");
  assert.equal(detectIntent("How much does it cost?").intent, "pricing");
  assert.equal(detectIntent("Do you take insurance?").intent, "faq");
});
check("answer handles opt-out and emergency without side effects", () => {
  const optOut = answer({ message: "STOP", tierId: "pro" });
  assert.equal(optOut.intent, "opt_out");
  assert.ok(optOut.events.some((event) => event.type === "opt_out"));
  const emergency = answer({ message: "There is swelling and fever", verticalId: "dental", tierId: "custom" });
  assert.equal(emergency.intent, "emergency");
  assert.ok(emergency.events.some((event) => event.type === "escalation"));
  assert.match(emergency.text, /emergency services/);
});
check("booking is gated by tier and captured leads are exposed", () => {
  const starter = answer({ message: "My name is Jordan Lee. Book tomorrow at 10am", tierId: "starter" });
  assert.equal(starter.intent, "booking");
  assert.equal(starter.booking, null);
  assert.ok(starter.events.some((event) => event.type === "feature_gate"));
  assert.equal(starter.lead.name, "Jordan Lee");
  const pro = answer({ message: "Book tomorrow at 10am", tierId: "pro", sessionId: "s1" });
  assert.ok(pro.booking);
  assert.equal(pro.booking.status, "held");
  assert.ok(pro.booking.offered.includes("10:30"));
});
check("missed-call text only sends for included tiers and respects opt-out", () => {
  assert.equal(handleMissedCall({ tierId: "starter" }).sent, true);
  assert.equal(handleMissedCall({ tierId: "custom" }).sent, true);
  assert.equal(handleMissedCall({ tierId: "starter", phone: "+15550000000", optedOut: true }).sent, false);
});
check("call summaries and CRM/follow-up payloads are structured", () => {
  const summary = createCallSummary({
    verticalId: "veterinary", tierId: "pro",
    transcript: [{ role: "caller", text: "My name is Ana, can I book a wellness exam?" }],
    outcome: { text: "Booked" },
  });
  assert.equal(summary.caller, "Ana");
  assert.equal(summary.reason, "booking");
  assert.deepEqual(summary.sentTo, ["crm", "email"]);
  const crm = crmSyncPayload({ lead: { name: "Jordan Lee", phone: "512-555-0199" }, intent: "booking" });
  assert.equal(crm.fields.firstname, "Jordan");
  assert.equal(crm.fields.lifecycle_stage, "appointment_requested");
  assert.match(composeFollowUp({ kind: "outbound" }).body, /Reply STOP/);
});

console.log("[routing]");
check("multi-location routing requires Custom tier", () => {
  const denied = routeInquiry({ tierId: "pro", serviceId: "whitening", intent: "booking" });
  assert.equal(denied.allowed, false);
  const allowed = routeInquiry({ tierId: "custom", serviceId: "whitening", intent: "booking", locationId: "main" });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.staff.id, "marcus");
  assert.equal(locationList().length, 3);
});

console.log("[integrations]");
acheck("Twilio HMAC-SHA1 signature verification", async () => {
  const params = { To: "+15551234567", From: "+15557654321", Body: "Hello" };
  const url = "https://example.com/webhooks/twilio/sms";
  const data = url + Object.keys(params).sort().map((key) => `${key}${params[key]}`).join("");
  const signature = createHmac("sha1", "secret").update(data).digest("base64");
  assert.equal(await verifyTwilioSignature(url, params, signature, "secret"), true);
  assert.equal(await verifyTwilioSignature(url, params, signature, "wrong"), false);
});
acheck("Stripe HMAC-SHA256 signature and timestamp window", async () => {
  const timestamp = Math.floor(Date.now() / 1000);
  const raw = '{"id":"evt_1"}';
  const signature = createHmac("sha256", "whsec").update(`${timestamp}.${raw}`).digest("hex");
  assert.equal(await verifyStripeSignature(raw, `t=${timestamp},v1=${signature}`, "whsec"), true);
  assert.equal(await verifyStripeSignature(raw, `t=${timestamp},v1=${signature}`, "other"), false);
  assert.equal(await verifyStripeSignature(raw, `t=1,v1=${signature}`, "whsec"), false);
});
acheck("Telnyx Ed25519 webhook signature verification", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  const timestamp = String(Math.floor(Date.now() / 1000));
  const raw = '{"data":{"event_type":"message.received"}}';
  const signature = sign(null, Buffer.from(`${timestamp}.${raw}`), privateKey).toString("base64");
  assert.equal(await verifyTelnyxSignature(raw, signature, timestamp, spki), true);
  assert.equal(await verifyTelnyxSignature(`${raw} `, signature, timestamp, spki), false);
  assert.equal(await verifyTelnyxSignature(raw, signature, "1", spki), false);
});
acheck("shared token and SMS provider selection are deterministic", async () => {
  const request = new Request("https://example.com/hook?token=abc", { headers: { "x-webhook-token": "abc" } });
  assert.equal(verifySharedToken(request, "abc"), true);
  assert.equal(verifySharedToken(request, "wrong"), false);
  assert.equal(verifySharedToken(new Request("https://example.com/hook?token=abc"), "abc"), false);
  assert.equal(safeEqual("abc", "abc"), true);
  assert.equal(safeEqual("abc", "ab"), false);
  const result = await deliverSms({}, { to: "+15551234567", body: "hello" });
  assert.equal(result.mode, "dry-run");
  assert.equal(providerStatus({}).sms, "dry-run");
  assert.equal(providerStatus({ TWILIO_ACCOUNT_SID: "ACx" }).sms, "configured");
});

console.log("[store + service]");
acheck("event store adds, lists and clears", async () => {
  const store = createStore();
  await store.add({ type: "faq", channel: "chat", label: "FAQ", detail: "insurance" });
  assert.equal((await store.list()).length, 1);
  await store.clear();
  assert.equal((await store.list()).length, 0);
});
acheck("service chat produces canonical jobs without network calls", async () => {
  const service = createService({});
  const result = await service.chat({
    message: "My name is Jordan Lee, email jordan@example.com. Can I book tomorrow at 10am?",
    tierId: "pro", sessionId: "svc-1",
  });
  assert.equal(result.intent, "booking");
  assert.ok(result.events.some((event) => event.type === "lead"));
  assert.ok(result.jobs.some((job) => job.kind === "crm"));
  assert.ok(result.jobs.some((job) => job.kind === "calendar"));
  assert.ok(result.jobs.every((job) => job.mode === "dry-run"));
  assert.equal(result.providers.ai, "deterministic-demo");
});
acheck("service missed-call, summary and routing paths run", async () => {
  const service = createService({});
  const missed = await service.missedCall({ phone: "+15551234567", tierId: "pro" });
  assert.equal(missed.sent, true);
  assert.equal(missed.jobs.filter((job) => job.kind === "sms").length, 2);
  const summary = await service.callSummary({ transcript: [{ role: "caller", text: "Please tell me the price." }], tierId: "pro" });
  assert.equal(summary.summary.reason, "pricing");
  const routing = await service.routing({ tierId: "custom", intent: "emergency" });
  assert.equal(routing.allowed, true);
});

console.log("[multi-tenancy + compliance]");
check("phone normalization and tenant row mapping", () => {
  assert.equal(normalizePhoneNumber("415-555-0100"), "+14155550100");
  assert.equal(normalizePhoneNumber("+1 (415) 555-0100"), "+14155550100");
  assert.equal(normalizePhoneNumber(""), "");
  const tenant = tenantFromRow(TENANT_ROW);
  assert.equal(tenant.id, "t_bright");
  assert.equal(tenant.tierId, "pro");
  assert.equal(tenant.state, "CA");
  assert.deepEqual(tenant.promptOverride, { rules: "Always confirm insurance before quoting prices." });
  assert.equal(tenant.calendarApiKeyRef, "BRIGHT_CALENDAR_KEY");
});
acheck("D1 resolves tenant from inbound To number", async () => {
  const resolver = createTenantResolver({ DB: fakeD1({ phone: [TENANT_ROW] }) });
  const tenant = await resolver.resolveByToNumber("415-555-0100");
  assert.equal(tenant.id, "t_bright");
  assert.equal(tenant.tierId, "pro");
  assert.equal(tenant.source, "d1");
  assert.equal(calendarCredentialStatus(tenant, { BRIGHT_CALENDAR_KEY: "x" }).configured, true);
  assert.equal(calendarCredentialStatus(tenant, {}).configured, false);
});
acheck("D1 miss and no-D1 paths fall back to env defaults", async () => {
  const missing = await createTenantResolver({
    DB: fakeD1({}), DEFAULT_VERTICAL: "veterinary", DEFAULT_TIER: "pro",
  }).resolveByToNumber("+14155550999");
  assert.equal(missing.source, "d1-miss");
  assert.equal(missing.verticalId, "veterinary");
  assert.equal(missing.tierId, "pro");
  const noDb = await createTenantResolver({}).resolveByToNumber("+14155550100");
  assert.equal(noDb.source, "env-without-d1");
  assert.equal(noDb.toNumber, "+14155550100");
  assert.equal(defaultTenant({}).id, "default");
});
check("compliance policy applies conservative defaults and tenant overrides", () => {
  assert.equal(normalizeJurisdiction("california"), "CA");
  assert.equal(ALL_PARTY_JURISDICTIONS.has("CA"), true);
  assert.equal(AI_DISCLOSURE_JURISDICTIONS.has("UT"), true);
  const unspecified = complianceForTenant({});
  assert.equal(unspecified.recordingConsentModel, "all_party");
  assert.equal(unspecified.needsExplicitConsent, true);
  assert.equal(unspecified.aiDisclosureRequired, true);
  const ca = complianceForTenant({ state: "CA" });
  assert.equal(ca.needsExplicitConsent, true);
  assert.match(ca.recordingDisclaimer, /consent/);
  const override = complianceForTenant({ state: "CA", recordingConsentModel: "one_party" });
  assert.equal(override.recordingConsentModel, "one_party");
  assert.equal(override.needsExplicitConsent, false);
  const requiredOnly = complianceForTenant({ state: "TX", aiDisclosurePolicy: "required_only" });
  assert.equal(requiredOnly.aiDisclosureRequired, false);
  const greeting = composeGreeting("Hi from our team.", ca, "voice");
  assert.match(greeting, /A\.I\. assistant/);
  assert.match(greeting, /consent/);
  assert.doesNotMatch(composeGreeting("Hi.", ca, "chat"), /consent/);
  assert.equal(evaluateRecordingConsent("Yes, I consent to recording"), "granted");
  assert.equal(evaluateRecordingConsent("No, do not record"), "denied");
  assert.equal(evaluateRecordingConsent("I have no idea"), null);
  assert.equal(evaluateRecordingConsent("Hello there"), null);
  assert.equal(complianceEvents(ca).length, 2);
});
acheck("tenant greeting, compliance events and calendar secret ref flow through service", async () => {
  const env = { DB: fakeD1({ phone: [TENANT_ROW] }), CALENDAR_API_KEY: "must-not-leak" };
  const service = createService(env);
  const result = await service.chat({
    message: "Do you take insurance? My name is Jordan Lee.",
    toNumber: "415-555-0100",
  });
  assert.equal(result.context.tenant.id, "t_bright");
  assert.match(result.greeting, /A\.I\. front desk for Bright Smile Dental/);
  assert.match(result.text, /A\.I\. assistant/);
  assert.ok(result.events.some((event) => event.type === "compliance"));
  assert.ok(result.events.some((event) => event.type === "recording_consent"));
  assert.ok(result.events.every((event) => !JSON.stringify(event).includes("must-not-leak")));
  const booked = await service.chat({ message: "Book tomorrow at 10am", toNumber: "415-555-0100" });
  const calendarJob = booked.jobs.find((job) => job.kind === "calendar");
  assert.equal(calendarJob.credentialRef, "BRIGHT_CALENDAR_KEY");
  assert.equal(JSON.stringify(calendarJob).includes("must-not-leak"), false);
  assert.equal(calendarJob.payload.tenantId, "t_bright");
});
acheck("publicTenantConfig never exposes secret values", () => {
  const tenant = tenantFromRow(TENANT_ROW);
  const publicConfig = publicTenantConfig(tenant, { BRIGHT_CALENDAR_KEY: "top-secret" });
  assert.equal(JSON.stringify(publicConfig).includes("top-secret"), false);
  assert.equal(publicConfig.calendar.ref, "BRIGHT_CALENDAR_KEY");
  assert.equal(publicConfig.calendar.configured, true);
});

console.log("[architecture + prompts + agents]");
check("integration matrix covers every declared capability", () => {
  const matrix = integrationMatrix();
  assert.equal(matrix.capabilities.length, 10);
  assert.equal(matrix.adapters.length, 14);
  assert.ok(matrix.adapters.every((adapter) => adapter.id && adapter.route));
  assert.deepEqual(Object.keys(matrix.contract.canonicalJob), ["kind", "payload", "to", "body"]);
  assert.ok(matrix.adapters.some((adapter) => adapter.capability === "multi_tenancy"));
  assert.ok(matrix.adapters.some((adapter) => adapter.capability === "compliance"));
});
check("grounded prompts include tenant hours, prompts and compliance", () => {
  const tenant = tenantFromRow(TENANT_ROW);
  const compliance = complianceForTenant(tenant);
  const prompt = buildAgentSystemPrompt("dental", "pro", { tenant, compliance });
  assert.match(prompt, /Bright Smile Dental/);
  assert.match(prompt, /Mon-Fri 08:00-17:00/);
  assert.match(prompt, /Always confirm insurance/);
  assert.match(prompt, /BRIGHT_CALENDAR_KEY/);
  assert.match(prompt, /all_party/);
  assert.doesNotMatch(prompt, /top-secret/);
  const base = buildAgentSystemPrompt("dental", "pro");
  assert.match(base, /never invent availability, prices/);
  assert.match(base, /hygiene visit/);
  const grounded = buildGroundedMessage({ text: "Booked at 9", events: [], intent: "booking" }, "dental");
  assert.match(grounded, /preserve every fact/);
  assert.match(grounded, /Detected intent: booking/);
});
acheck("cloudflare entrypoints use official SDKs and export both Agent classes", async () => {
  const agentSource = await readFile(new URL("../src/agent.mjs", import.meta.url), "utf8");
  const workerSource = await readFile(new URL("../src/worker.mjs", import.meta.url), "utf8");
  assert.match(agentSource, /export class ReceptionistAgent extends Agent/);
  assert.match(agentSource, /export class PhoneReceptionistAgent extends VoiceAgentBase/);
  assert.match(agentSource, /outputFormat: "pcm_16000"/);
  assert.match(workerSource, /export \{ ReceptionistAgent, PhoneReceptionistAgent \}/);
  assert.match(workerSource, /routeAgentRequest/);
  assert.match(workerSource, /TwilioAdapter\.handleRequest\(request, env, "PHONE_RECEPTIONIST", options\)/);
  assert.match(workerSource, /new TelnyxJWTEndpoint/);
});
check("agent catalog is provider-neutral and node-safe", () => {
  const catalog = agentCatalog();
  assert.ok(typeof catalog === "object");
  assert.ok(catalog.text.routes[0].includes("RECEPTIONIST"));
  assert.ok(catalog.voice.routes[0].includes("PHONE_RECEPTIONIST"));
});

console.log("[worker core HTTP contract]");
acheck("worker core health, tiers, integrations and route map", async () => {
  const response = await core.fetch(new Request("https://example.com/api/health"), {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.version, VERSION);
  assert.equal(VERSION, "1.2.0");
  assert.equal(body.multiTenant, true);
  assert.deepEqual(body.tiers, ["starter", "pro", "custom"]);
  assert.equal(body.verticals.length, 5);
  assert.ok(routeMap().some((route) => route.includes("/twilio/voice")));
  const tiers = await (await core.fetch(new Request("https://example.com/api/tiers"), {})).json();
  assert.equal(tiers.tiers.length, 3);
  const integrations = await (await core.fetch(new Request("https://example.com/api/integrations"), {})).json();
  assert.equal(integrations.capabilities.length, 10);
});
acheck("worker core resolves tenant by To number without leaking secrets", async () => {
  const response = await core.fetch(
    new Request("https://example.com/api/tenants/resolve?to=415-555-0100"),
    { DB: fakeD1({ phone: [TENANT_ROW] }), BRIGHT_CALENDAR_KEY: "do-not-print", ALLOW_UNAUTHENTICATED_ADMIN: "true" },
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.normalizedTo, "+14155550100");
  assert.equal(body.tenant.id, "t_bright");
  assert.equal(body.tenant.calendar.configured, true);
  assert.equal(JSON.stringify(body).includes("do-not-print"), false);
});
acheck("worker core chat uses To-number tenant and compliance greeting", async () => {
  const response = await core.fetch(new Request("https://example.com/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message: "Do you take insurance?", toNumber: "415-555-0100" }),
  }), { DB: fakeD1({ phone: [TENANT_ROW] }) });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.intent, "faq");
  assert.match(body.greeting, /Bright Smile Dental/);
  assert.equal(body.context.tenant.id, "t_bright");
  assert.ok(body.events.length >= 1);
});
acheck("worker core admin endpoint rejects missing or wrong token", async () => {
  const env = { ADMIN_TOKEN: "expected" };
  const missing = await core.fetch(new Request("https://example.com/api/admin/clear", { method: "POST" }), env);
  assert.equal(missing.status, 401);
  const wrong = await core.fetch(new Request("https://example.com/api/admin/clear", {
    method: "POST", headers: { "x-admin-token": "wrong" },
  }), env);
  assert.equal(wrong.status, 401);
  const allowed = await core.fetch(new Request("https://example.com/api/admin/clear?token=expected", {
    method: "POST",
  }), env);
  assert.equal(allowed.status, 200);
});
acheck("worker core Twilio webhook verifies signature and routes by To", async () => {
  const url = "https://example.com/webhooks/twilio/sms";
  const params = { Body: "Do you take insurance?", From: "+15551234567", To: "+14155550100" };
  const raw = new URLSearchParams(params).toString();
  const data = url + Object.keys(params).sort().map((key) => `${key}${params[key]}`).join("");
  const signature = createHmac("sha1", "secret").update(data).digest("base64");
  const valid = await core.fetch(new Request(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": signature },
    body: raw,
  }), { DB: fakeD1({ phone: [TENANT_ROW] }), TWILIO_AUTH_TOKEN: "secret" });
  assert.equal(valid.status, 200);
  assert.match(await valid.text(), /A\.I\. assistant/);
  const invalid = await core.fetch(new Request(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": "bad" },
    body: raw,
  }), { TWILIO_AUTH_TOKEN: "secret" });
  assert.equal(invalid.status, 403);
});
acheck("worker core generic webhook and unknown route behave deterministically", async () => {
  const unauthorized = await core.fetch(new Request("https://example.com/webhooks/generic", {
    method: "POST", body: "{}",
  }), { WEBHOOK_TOKEN: "abc" });
  assert.equal(unauthorized.status, 401);
  const authorized = await core.fetch(new Request("https://example.com/webhooks/generic", {
    method: "POST", headers: { "x-webhook-token": "abc" }, body: '{"tenantId":"t_bright"}',
  }), { WEBHOOK_TOKEN: "abc" });
  assert.equal(authorized.status, 200);
  const notFound = await core.fetch(new Request("https://example.com/nope"), {});
  assert.equal(notFound.status, 404);
});

console.log("[v1.1 hardening]");
check("carrier-standard opt-out keywords are normalized", () => {
  for (const value of ["STOP", "stop.", "STOPALL", "stop all", "Unsubscribe", "END", "QUIT", "CANCEL", "REVOKE", "OPTOUT", "opt out"]) {
    assert.equal(isOptOut(value), true, `opt-out not recognized: ${value}`);
  }
  assert.equal(isOptOut("stopping by tomorrow"), false);
  assert.equal(isOptOut("no idea"), false);
});
check("booking wording in person does not trigger human handoff", () => {
  assert.equal(detectIntent("Can I come in person for a cleaning?").intent, "booking");
  assert.equal(detectIntent("Can I speak to a human?").intent, "human");
});
acheck("D1 event writes keep unique ids and tenant attribution", async () => {
  const db = recordingD1();
  const store = createStore({ DB: db });
  await store.add({ id: "evt-fixed", type: "chat", tenant_id: "t_alpha", to_number: "+14155550100" });
  await store.add({ type: "chat", tenant_id: "t_alpha" });
  assert.match(db.calls[0].sql, /tenant_id/);
  assert.match(db.calls[0].sql, /to_number/);
  assert.equal(db.calls[0].params[9], "t_alpha");
  assert.equal(db.calls[0].params[10], "+14155550100");
  const anonDb = recordingD1();
  const anonStore = createStore({ DB: anonDb });
  await anonStore.add({ type: "chat" });
  await anonStore.add({ type: "chat" });
  assert.notEqual(anonDb.calls[0].params[0], anonDb.calls[1].params[0]);
});
acheck("persisted opt-out suppresses missed-call and callback SMS jobs", async () => {
  const store = createStore({});
  await store.addOptOut("512-555-0199", "test");
  const service = createService({}, { store });
  const missed = await service.missedCall({ phone: "512-555-0199", tierId: "pro" });
  assert.equal(missed.sent, false);
  assert.ok(missed.events.some((event) => event.type === "opt_out"));
  const callback = await service.chat({ message: "Text me back", phone: "512-555-0199", tierId: "pro" });
  assert.equal(callback.jobs.some((job) => job.kind === "sms"), false);
});
acheck("late opt-out suppresses a queued SMS at dispatch", async () => {
  const store = createStore({});
  const queued = [];
  const service = createService({}, { store, enqueue: async (job) => queued.push(job) });
  const callback = await service.chat({ message: "Text me back", phone: "512-555-0201", tierId: "pro" });
  const smsJob = callback.jobs.find((job) => job.kind === "sms");
  assert.ok(smsJob, "expected a queued SMS job before opt-out");
  assert.ok(queued.some((job) => job.kind === "sms"));
  await store.addOptOut("512-555-0201", "late-stop");
  const dispatched = await service.dispatch(smsJob);
  assert.equal(dispatched.mode, "opt_out_suppressed");
  assert.equal(dispatched.suppressed, true);
});
acheck("D1 opt-out write failure is explicit and does not grant a memory opt-out", async () => {
  const db = {
    prepare() {
      return {
        bind() {
          return {
            async run() { throw new Error("d1 unavailable"); },
            async all() { return { results: [] }; },
          };
        },
      };
    },
  };
  const store = createStore({ DB: db });
  const result = await store.addOptOut("512-555-0202", "test");
  assert.equal(result.ok, false);
  assert.equal(result.reason, "d1_write_failed");
});
acheck("D1 opt-out read failure fails closed for SMS", async () => {
  const db = {
    prepare() {
      return {
        bind() {
          return {
            async all() { throw new Error("d1 unavailable"); },
            async run() { return { success: true }; },
          };
        },
      };
    },
  };
  const store = createStore({ DB: db });
  assert.equal(await store.isOptedOut("512-555-0203"), true);
});
acheck("emergency answers declare an escalation side effect", async () => {
  const service = createService({});
  const result = await service.chat({ message: "I cannot breathe", tierId: "pro" });
  assert.equal(result.intent, "emergency");
  assert.ok(result.jobs.some((job) => job.kind === "escalation"));
});
acheck("admin endpoints fail closed when ADMIN_TOKEN is unset", async () => {
  const url = "https://example.com/api/admin/clear";
  const denied = await core.fetch(new Request(url, { method: "POST" }), {});
  assert.equal(denied.status, 401);
  const allowed = await core.fetch(new Request(url, { method: "POST" }), {
    ALLOW_UNAUTHENTICATED_ADMIN: "true",
  });
  assert.equal(allowed.status, 200);
});
acheck("duplicate Twilio webhook deliveries are acknowledged once", async () => {
  const env = { WEBHOOK_TOKEN: "unused", TWILIO_AUTH_TOKEN: "secret" };
  const requestFor = (sid) => {
    const url = "https://example.com/webhooks/twilio/sms";
    const params = { Body: "STOP", From: "+15551234567", MessageSid: sid, To: "+14155550100" };
    const data = url + Object.keys(params).sort().map((key) => `${key}${params[key]}`).join("");
    const signature = createHmac("sha1", "secret").update(data).digest("base64");
    return new Request(url, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": signature },
      body: new URLSearchParams(params).toString(),
    });
  };
  const first = await core.fetch(requestFor("SM-v11-1"), env, {});
  assert.equal(first.status, 200);
  assert.match(await first.text(), /opted out/);
  const duplicate = await core.fetch(requestFor("SM-v11-1"), env, {});
  assert.equal(duplicate.status, 200);
  assert.doesNotMatch(await duplicate.text(), /opted out/);
});
acheck("webhook idempotency survives a fresh store over persistent D1", async () => {
  const db = dedupeD1();
  const first = await createStore({ DB: db }).recordWebhook("twilio", "SM-persist-v11");
  const afterRestart = await createStore({ DB: db }).recordWebhook("twilio", "SM-persist-v11");
  assert.equal(first, true);
  assert.equal(afterRestart, false);
});
acheck("malformed Telnyx JSON returns 400 without internals", async () => {
  const response = await core.fetch(new Request("https://example.com/webhooks/telnyx/sms", {
    method: "POST",
    headers: { "content-type": "application/json", "x-webhook-token": "abc" },
    body: "{bad-json",
  }), { WEBHOOK_TOKEN: "abc" }, {});
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.error, "invalid_json");
  assert.equal(JSON.stringify(body).includes("bad-json"), false);
});
acheck("internal errors return a request id but no exception detail", async () => {
  const response = await core.fetch(new Request("https://example.com/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  }), {}, {}, {
    tenantResolver: { resolveByToNumber() { throw new Error("SECRET_SQL_DETAIL"); } },
  });
  assert.equal(response.status, 500);
  const body = await response.json();
  assert.equal(body.error, "internal_error");
  assert.ok(body.requestId);
  assert.equal(JSON.stringify(body).includes("SECRET_SQL_DETAIL"), false);
});
acheck("queue consumer acks success and retries failed side effects", async () => {
  let acked = 0;
  let retried = 0;
  const messages = [
    { body: { kind: "unknown_job", payload: {} }, ack() { acked += 1; }, retry() { retried += 1; } },
    { body: { kind: "event", payload: { type: "queue_ok", detail: "ok" } }, ack() { acked += 1; }, retry() { retried += 1; } },
  ];
  await core.queue({ messages }, {});
  assert.equal(retried, 1);
  assert.equal(acked, 1);
});
acheck("agent guard, queue shape and release builder are v1.1 hardened", async () => {
  const agentSource = await readFile(new URL("../src/agent.mjs", import.meta.url), "utf8");
  assert.match(agentSource, /agentAdminAuthorized/);
  assert.match(agentSource, /kind: "event"/);
  assert.match(agentSource, /kind: "crm"/);
  const buildSource = await readFile(new URL("../tools/build-release.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(buildSource, /\/home\/aj\/Desktop/);
  assert.match(buildSource, /package\.json/);
  assert.match(buildSource, /wrangler\.jsonc/);
});
acheck("dev vars example declares every non-binding env var read by src", async () => {
  const sourceFiles = ["worker-core.mjs", "agent.mjs", "service.mjs", "integrations.mjs", "tenants.mjs", "phrasing.mjs", "prompt.mjs", "email.mjs"];
  const bindings = new Set(["DB", "AI", "ASSETS", "SIDE_EFFECTS", "RECEPTIONIST", "PHONE_RECEPTIONIST"]);
  const used = new Set();
  for (const file of sourceFiles) {
    const source = await readFile(new URL(`../src/${file}`, import.meta.url), "utf8");
    for (const match of source.matchAll(/\benv\??\.([A-Z][A-Z0-9_]*)/g)) used.add(match[1]);
  }
  const example = await readFile(new URL("../.dev.vars.example", import.meta.url), "utf8");
  const declared = new Set([...example.matchAll(/^\s*([A-Z][A-Z0-9_]*)=/gm)].map((match) => match[1]));
  const missing = [...used].filter((name) => !bindings.has(name) && !declared.has(name));
  assert.deepEqual(missing, []);
});


console.log("[reviewer regression fixes]");
check("event records normalize camelCase queue attribution", () => {
  const record = normalizeEventRecord({
    tenantId: "t_beta", toNumber: "+14155550199", sessionId: "q-1",
    verticalId: "dental", tierId: "pro",
  });
  assert.equal(record.tenant_id, "t_beta");
  assert.equal(record.to_number, "+14155550199");
  assert.equal(record.session_id, "q-1");
  assert.equal(record.vertical, "dental");
  assert.equal(record.tier, "pro");
});
acheck("event writes report DB failure so the queue can retry", async () => {
  const failingDb = {
    prepare() {
      return {
        bind() {
          return {
            async all() { return { results: [] }; },
            async run() { throw new Error("simulated D1 outage"); },
          };
        },
      };
    },
  };
  const store = createStore({ DB: failingDb });
  const record = await store.add({ type: "chat", tenant_id: "t_beta" });
  assert.equal(record.ok, false);
  const service = createService({}, { store });
  const dispatched = await service.dispatch({ kind: "event", payload: { type: "chat" } });
  assert.equal(dispatched.ok, false);
});
acheck("created_at uses one D1-compatible timestamp format", async () => {
  const record = await createStore().add({ type: "chat" });
  assert.match(record.created_at, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
});
acheck("webhook dedupe uses the INSERT result under concurrency", async () => {
  const db = dedupeD1();
  const results = await Promise.all([
    createStore({ DB: db }).recordWebhook("twilio", "SM-concurrent"),
    createStore({ DB: db }).recordWebhook("twilio", "SM-concurrent"),
  ]);
  assert.equal(results.filter(Boolean).length, 1);
});
acheck("escalation delivery requires a signing token and a safe URL", async () => {
  const unsigned = await deliverEscalation(
    { ESCALATION_WEBHOOK_URL: "https://oncall.example.com/hook" },
    { reason: "emergency" },
  );
  assert.equal(unsigned.ok, false);
  assert.equal(unsigned.reason, "escalation_token_required");
  const unsafe = await deliverEscalation(
    { ESCALATION_WEBHOOK_URL: "https://[::1]/hook", ESCALATION_WEBHOOK_TOKEN: "secret" },
    { reason: "emergency" },
  );
  assert.equal(unsafe.ok, false);
  assert.equal(unsafe.reason, "unsafe_webhook_url");
  assert.equal(safeWebhookUrl("https://[::ffff:127.0.0.1]/hook"), null);
  assert.equal(safeWebhookUrl("https://[2606:4700::1111]/hook"), "https://[2606:4700::1111]/hook");
});
check("recording consent state gates transcript retention", () => {
  const allParty = complianceForTenant({ state: "CA" });
  const granted = applyRecordingConsent({}, "Yes, I consent to recording", allParty);
  assert.equal(granted.status, "granted");
  assert.equal(granted.allowRecording, true);
  assert.equal(granted.events.length, 1);
  const denied = applyRecordingConsent({}, "No, do not record", allParty);
  assert.equal(denied.status, "denied");
  assert.equal(denied.allowRecording, false);
  const oneParty = complianceForTenant({ recordingConsentModel: "one_party" });
  assert.equal(applyRecordingConsent({}, "No, do not record", oneParty).allowRecording, true);
});
check("recording consent filters nonessential voice jobs on every path", () => {
  const jobs = [
    { kind: "event", payload: { type: "note" } },
    { kind: "escalation", payload: { reason: "urgent" } },
    { kind: "crm", payload: {} },
    { kind: "email", payload: {} },
    { kind: "sms", payload: {} },
  ];
  assert.deepEqual(consentFilteredJobs(jobs, true).map((job) => job.kind), ["event", "escalation", "crm", "email", "sms"]);
  assert.deepEqual(consentFilteredJobs(jobs, false).map((job) => job.kind), ["event", "escalation"]);
});
check("voice scripts add opt-out language when a number is collected", () => {
  const script = withVoiceOptOut("May I have your phone number to text the confirmation?");
  assert.match(script, /Reply STOP/i);
  assert.equal(withVoiceOptOut("What day works best?"), "What day works best?");
});
check("timezone-aware business window does not depend on Workers UTC", () => {
  const fridayAfternoonUtc = new Date("2026-11-27T20:15:00Z");
  const fridayEveningLocal = new Date("2026-11-28T01:15:00Z");
  assert.equal(timeWindow(fridayAfternoonUtc, { timezone: "America/New_York" }).afterHours, false);
  assert.equal(timeWindow(fridayEveningLocal, { timezone: "America/New_York" }).afterHours, true);
});
acheck("public side effects are blocked when live credentials are configured", async () => {
  const liveEnv = { CRM_WEBHOOK_URL: "https://crm.example.com/hook" };
  const denied = await core.fetch(new Request("https://example.com/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message: "Do you take insurance?" }),
  }), liveEnv);
  assert.equal(denied.status, 401);
  const allowedBody = await (await core.fetch(new Request("https://example.com/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message: "Do you take insurance?" }),
  }), { ...liveEnv, ALLOW_UNAUTHENTICATED_ADMIN: "true" })).json();
  assert.equal(allowedBody.intent, "faq");
});
acheck("Twilio voice upgrade requires a signature or explicit lab opt-in", async () => {
  const url = "https://example.com/twilio/voice?To=%2B14155550100";
  let verifiedTarget = null;
  const hooks = {
    twilioVoice(_request, _env, verified) {
      verifiedTarget = verified?.to || null;
      return new Response("upgraded", { status: 200 });
    },
  };
  const lab = await core.fetch(new Request(url), { ALLOW_UNAUTHENTICATED_ADMIN: "true" }, {}, hooks);
  assert.equal(lab.status, 200);
  assert.equal(verifiedTarget, "+14155550100");
  const rejected = await core.fetch(new Request(url), { TWILIO_AUTH_TOKEN: "secret" }, {}, hooks);
  assert.equal(rejected.status, 403);
  const signature = createHmac("sha1", "secret").update(url).digest("base64");
  const signed = await core.fetch(new Request(url, { headers: { "x-twilio-signature": signature } }), { TWILIO_AUTH_TOKEN: "secret" }, {}, hooks);
  assert.equal(signed.status, 200);
});
acheck("exhausted queue jobs are recorded and acked instead of looping", async () => {
  let acked = 0;
  let retried = 0;
  await core.queue({
    messages: [{
      attempts: 5,
      body: { kind: "unknown_job", payload: { tenantId: "t_beta" } },
      ack() { acked += 1; },
      retry() { retried += 1; },
    }],
  }, { QUEUE_MAX_RETRIES: "5" });
  assert.equal(acked, 1);
  assert.equal(retried, 0);
});
acheck("voice agent source enforces disclosure, consent, tier and job forwarding", async () => {
  const agentSource = await readFile(new URL("../src/agent.mjs", import.meta.url), "utf8");
  assert.match(agentSource, /await this\.speak\(connection, announced\)/);
  assert.match(agentSource, /applyRecordingConsent/);
  assert.match(agentSource, /const jobs = consentFilteredJobs\(\[/);
  assert.match(agentSource, /hasFeature\(tierId, "voice_247"\)/);
  assert.match(agentSource, /result\.jobs/);
  assert.match(agentSource, /kind: "escalation"/);
  assert.doesNotMatch(agentSource, /agentState: this\.state/);
  const workerSource = await readFile(new URL("../src/worker.mjs", import.meta.url), "utf8");
  assert.match(workerSource, /onBeforeConnect/);
  assert.doesNotMatch(workerSource, /authorize: async \(\) => true/);
});
acheck("deployment templates avoid hardcoded defaults and shared queue names", async () => {
  const configSource = await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  const config = JSON.parse(configSource);
  assert.ok(config.queues.producers[0].queue.includes(config.name));
  assert.ok(config.queues.producers[1].queue.includes(config.name));
  assert.ok(config.d1_databases[0].database_name.includes(config.name));
  assert.equal(config.vars.QUEUE_MAX_RETRIES, "5");
  const terraform = await readFile(new URL("../deploy/terraform/main.tf", import.meta.url), "utf8");
  assert.match(terraform, /variable "default_vertical"/);
  assert.match(terraform, /variable "default_tier"/);
  assert.doesNotMatch(terraform, /text = "dental"/);
  assert.doesNotMatch(terraform, /text = "starter"/);
  const schema = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
  assert.match(schema, /0002_v1_1\.sql/);
  const demoSource = await readFile(new URL("../tools/demo-server.mjs", import.meta.url), "utf8");
  assert.match(demoSource, /server\.listen\(port, "127\.0\.0\.1"/);
  assert.match(demoSource, /process\.once\("SIGTERM", shutdown\)/);
});

console.log("[live demo server]");
acheck("demo server serves UI and all credential-free endpoints", async () => {
  const child = spawn(process.execPath, ["tools/demo-server.mjs"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: { ...process.env, PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`demo server startup timeout: ${output}`)), 10000);
    child.stdout.on("data", (chunk) => {
      output += chunk.toString();
      const match = output.match(/http:\/\/localhost:(\d+)/);
      if (match) { clearTimeout(timer); resolve(Number(match[1])); }
    });
    child.stderr.on("data", (chunk) => { output += chunk.toString(); });
    child.on("exit", (code) => { clearTimeout(timer); reject(new Error(`demo server exited ${code}: ${output}`)); });
  });
  try {
    const base = `http://127.0.0.1:${port}`;
    const page = await fetch(base);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Front desk chat/);
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.mode, "credential-free-demo");
    const chat = await (await fetch(`${base}/api/chat`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Book tomorrow at 10am", tierId: "pro" }),
    })).json();
    assert.match(chat.intent, /booking|appointment_request/);
    assert.ok(chat.booking);
    const voice = await (await fetch(`${base}/api/voice/connect`, {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}",
    })).json();
    assert.equal(voice.mode, "simulated-voice");
    assert.ok(voice.summary.actionItems.length >= 3);
    const seed = await (await fetch(`${base}/api/demo/seed`, {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}",
    })).json();
    assert.ok(seed.seeded >= 3);
    assert.ok(seed.turns.every((turn) => typeof turn.intent === "string"));
    assert.ok(seed.turns.some((turn) => turn.specialty));
  } finally {
    child.kill("SIGTERM");
  }
});


// --- v1.1 specialty-content regression pass (strict independent audit) ---
check("tier gate preserves safety sentences in gated replies", () => {
  const result = runRules([{
    id: "safety_probe",
    intent: "probe",
    test: () => true,
    reply: "Call emergency services immediately. I can hold a slot.",
    booking: () => ({ status: "held" }),
    events: [],
  }], "probe", { tierId: "starter", channel: "chat" });
  assert.equal(result.booking, null);
  assert.match(result.replyText, /Call emergency services immediately/);
  assert.ok(result.events.some((event) => event.type === "feature_gate"));
});

check("emergency handoff script does not claim unsent caller details", () => {
  const scenario = SPECIALTY.scenario.find((item) => item.expectPriority === "urgent");
  assert.ok(scenario, "specialty must declare an urgent scenario");
  for (const tierId of ["starter", "pro"]) {
    const result = specialtyDecide(scenario.message, { tierId, channel: "chat", message: scenario.message });
    assert.match(result.replyText, /emergency services|emergency hospital|urgent medical care|nearest emergency/i, `${tierId}: ${scenario.message}`);
    assert.doesNotMatch(result.replyText, /with your number and (the exact words|the signs) you (used|described)/i);
  }
});

acheck("demo selects the build default vertical", async () => {
  const source = await readFile(new URL("../public/demo.js", import.meta.url), "utf8");
  assert.match(source, /\$\("#vertical"\)\.value = meta\.vertical;/);
});

acheck("static quick prompts are specialty-neutral", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /Can I book a cleaning tomorrow at 10am\?|I have swelling and a fever/);
});

check("massage medical red flags route to intake instead of a hold", () => {
  const result = specialtyDecide("I am pregnant and have severe abdominal pain, can I book a massage today?", { tierId: "pro", channel: "chat" });
  assert.equal(result.intent, "massage_red_flag");
  assert.equal(result.booking, null);
  assert.match(result.replyText, /emergency services|licensed therapist/i);
});

check("massage pricing FAQ answers pricing, not arrival instructions", () => {
  const result = specialtyDecide("How much does a 60 minute session cost?", { tierId: "pro", channel: "chat" });
  assert.equal(result.intent, "massage_faq");
  assert.match(result.replyText, /pric|rate|cost|confirm/i);
  assert.doesNotMatch(result.replyText, /arrive ten minutes early/i);
});

check("gift-card script does not promise an email/SMS that is not queued", () => {
  const result = specialtyDecide("Do you have a gift card option?", { tierId: "pro", channel: "chat" });
  assert.equal(result.intent, "gift_card_faq");
  assert.doesNotMatch(result.replyText, /i can email|sent by text or email/i);
  assert.equal((result.jobs || []).length, 0);
});

acheck("demo applies specialty selection after vertical options are rendered", async () => {
  const source = await readFile(new URL("../public/demo.js", import.meta.url), "utf8");
  const options = source.indexOf('$("#vertical").innerHTML =');
  const render = source.indexOf("renderSpecialty(specialty);");
  assert.ok(options > -1, "vertical options must be rendered");
  assert.ok(render > -1, "specialty metadata must be rendered");
  assert.ok(options < render, "specialty preselection must run after options exist");
  assert.match(source, /\$\("#vertical"\)\.value = meta\.vertical;/);
});

acheck("optional model phrasing has explicit token and time budgets", async () => {
  const source = await readFile(new URL("../src/phrasing.mjs", import.meta.url), "utf8");
  assert.match(source, /USE_AI_PHRASE !== "true"/);
  assert.match(source, /AbortSignal\.timeout\(8000\)/);
  assert.match(source, /maxOutputTokens: 300/);
  assert.match(source, /return result\.text/);
});

console.log("[email channel]");

const SAMPLE_EMAIL = [
  "From: \"Jordan Lee\" <Jordan@Example.COM>",
  "To: frontdesk@brightsmile.example",
  "Subject: =?UTF-8?B?Q2FuIEkgYm9vayBhbiBhcHBvaW50bWVudD8=?=",
  "Message-ID: <abc123@example.com>",
  "Content-Type: multipart/alternative; boundary=\"b1\"",
  "",
  "--b1",
  "Content-Type: text/plain; charset=utf-8",
  "Content-Transfer-Encoding: quoted-printable",
  "",
  "Hi, I need a cleaning next week=2E My number is 512-555-0100.",
  "--b1",
  "Content-Type: text/html; charset=utf-8",
  "",
  "<p>Hi, I need a <b>cleaning</b> next week.</p>",
  "--b1--",
].join("\r\n");

check("email addresses normalize and invalid values are rejected", () => {
  assert.equal(normalizeEmailAddress("  Jordan <Jordan@Example.COM> "), "jordan@example.com");
  assert.equal(normalizeEmailAddress("mailto:desk@clinic.example"), "desk@clinic.example");
  assert.equal(normalizeEmailAddress("not-an-address"), "");
  assert.equal(normalizeEmailAddress(""), "");
});

check("email opt-out keywords are recognized without matching normal requests", () => {
  assert.equal(isEmailOptOut("unsubscribe"), true);
  assert.equal(isEmailOptOut("Please remove me from this list"), true);
  assert.equal(isEmailOptOut("STOP"), true);
  assert.equal(isEmailOptOut("I would like to book a massage on Saturday"), false);
  assert.equal(isEmailOptOut("Can I stop by tomorrow?"), false);
});

check("inbound MIME parser prefers plain text and decodes headers", () => {
  const parsed = parseInboundEmail(SAMPLE_EMAIL);
  assert.equal(parsed.from, "jordan@example.com");
  assert.equal(parsed.to, "frontdesk@brightsmile.example");
  assert.equal(parsed.subject, "Can I book an appointment?");
  assert.equal(parsed.messageId, "<abc123@example.com>");
  assert.match(parsed.text, /cleaning next week\./);
  assert.equal(parsed.autoSubmitted, false);
});

check("inbound MIME parser falls back to HTML and flags auto-submitted mail", () => {
  const raw = [
    "From: out-of-office@example.com",
    "Subject: away",
    "Auto-Submitted: auto-replied",
    "Content-Type: text/html; charset=utf-8",
    "",
    "<p>I am away. <b>Back Monday</b></p>",
  ].join("\r\n");
  const parsed = parseInboundEmail(raw);
  assert.equal(parsed.autoSubmitted, true);
  assert.equal(parsed.text, "I am away. Back Monday");
});

check("quoted reply history is stripped", () => {
  const text = "Can you fit me in Friday?\n\nOn Tue, Dec 16, 2026 at 9:12 AM Front Desk <desk@example.com> wrote:\n> old thread\n> more";
  assert.equal(stripQuotedReply(text), "Can you fit me in Friday?");
  assert.equal(stripQuotedReply(">only quoted"), "");
});

check("MIME builder round-trips through the parser", () => {
  const mime = buildMimeMessage({
    from: "Front Desk <desk@clinic.example>", to: "patient@example.com",
    subject: "Café appointment résumé", text: "Held for 10:30.\nSecond line.", html: "<p>Held for 10:30.</p>",
  });
  assert.doesNotMatch(mime.replace(/\r\n/g, ""), /\n/, "message must use CRLF line endings only");
  assert.match(mime, /Content-Transfer-Encoding: 8bit/);
  const parsed = parseInboundEmail(mime);
  assert.equal(parsed.from, "desk@clinic.example");
  assert.equal(parsed.to, "patient@example.com");
  assert.equal(parsed.subject, "Café appointment résumé");
  assert.equal(parsed.text, "Held for 10:30.\r\nSecond line.");
});

check("address headers keep the addr-spec ASCII and fold encoded words", () => {
  const formatted = formatAddressHeader("José Álvarez <jose@example.com>");
  assert.match(formatted, /<jose@example\.com>$/);
  assert.match(formatted, /^=\?UTF-8\?B\?/);
  assert.equal(decodeEncodedWords(encodeHeaderValue("é".repeat(120))), "é".repeat(120));
  assert.equal(decodeEncodedWords("=?UTF-8?B?Q2Fmw6k=?= =?UTF-8?B?IQ==?="), "Café!");
});

check("inbound parts honour their declared charset", () => {
  const raw = [
    "From: s@example.com", "To: d@example.com", "Subject: latin",
    "Content-Type: text/plain; charset=ISO-8859-1",
    "Content-Transfer-Encoding: quoted-printable",
    "", "Caf=E9 au lait",
  ].join("\r\n");
  assert.equal(parseInboundEmail(raw).text, "Café au lait");
});

check("outbound templates carry an opt-out notice", () => {
  const vertical = resolveVertical(SPECIALTY.verticalId);
  assert.match(renderEmail({ template: "new_lead", data: { name: "Sam" }, vertical, specialty: SPECIALTY }).text, /UNSUBSCRIBE/);
  assert.doesNotMatch(renderEmail({ template: "inbound_reply", data: { replyText: "Hi" }, vertical, specialty: SPECIALTY }).text, /UNSUBSCRIBE/);
});

check("email templates render per-specialty copy", () => {
  const vertical = resolveVertical(SPECIALTY.verticalId);
  const rendered = renderEmail({ template: "new_lead", data: { name: "Jordan" }, vertical, specialty: SPECIALTY });
  assert.match(rendered.subject, new RegExp(vertical.businessName));
  assert.match(rendered.text, /Jordan/);
  assert.match(rendered.html, /^<p>/);
  assert.ok(SPECIALTY.emailTemplates[rendered.template], "specialty must own its email copy");
  const reply = renderEmail({ template: "inbound_reply", data: { subject: "Question", replyText: "We can help." }, vertical, specialty: SPECIALTY });
  assert.equal(reply.subject, "Re: Question");
  assert.match(reply.text, /We can help\./);
});

acheck("email provider selection is deterministic", async () => {
  assert.equal(emailProvider({}), "dry-run");
  assert.equal(emailProvider({ EMAIL: {} }), "cloudflare");
  assert.equal(emailProvider({ RESEND_API_KEY: "k" }), "resend");
  assert.equal(emailProvider({ SENDGRID_API_KEY: "k" }), "sendgrid");
  assert.equal(emailProvider({ MAILGUN_API_KEY: "k" }), "dry-run");
  assert.equal(emailProvider({ MAILGUN_API_KEY: "k", MAILGUN_DOMAIN: "mg.example" }), "mailgun");
  assert.equal(emailProvider({ EMAIL_PROVIDER: "webhook", EMAIL_WEBHOOK_URL: "https://example.com/hook" }), "webhook");
  const delivery = await deliverEmail({}, { to: "patient@example.com", subject: "s", text: "t" });
  assert.deepEqual([delivery.ok, delivery.mode, delivery.provider], [true, "dry-run", "dry-run"]);
  assert.equal(emailProviderStatus({}).mode, "dry-run");
});

acheck("email opt-out persists and suppresses queued email", async () => {
  const env = { DEFAULT_VERTICAL: SPECIALTY.verticalId, DEFAULT_TIER: "pro" };
  const store = createStore(env);
  assert.equal(await store.isEmailOptedOut("patient@example.com"), false);
  const saved = await store.addEmailOptOut("Patient@Example.com", "test");
  assert.deepEqual([saved.ok, saved.email], [true, "patient@example.com"]);
  assert.equal(await store.isEmailOptedOut("patient@example.com"), true);
  const service = createService(env, { store });
  const result = await service.dispatch({ kind: "email", to: "patient@example.com", payload: { template: "new_lead", fields: { email: "patient@example.com" } } });
  assert.equal(result.suppressed, true);
  assert.equal(result.mode, "opt_out_suppressed");
});

acheck("service inbound email replies through the provider adapter", async () => {
  const env = { DEFAULT_VERTICAL: SPECIALTY.verticalId, DEFAULT_TIER: "pro" };
  const service = createService(env);
  const inbound = await service.emailInbound({
    from: "Jordan@Example.com", to: "frontdesk@example.com",
    subject: "Cleaning next week", text: "Hi, can I book a cleaning next week?",
    deliver: false,
  });
  assert.equal(inbound.replied, true);
  assert.equal(inbound.reply.subject, "Re: Cleaning next week");
  assert.equal(inbound.delivery.mode, "suppressed");
  assert.ok(inbound.result.intent);
  assert.equal(inbound.context.channel, "email");
});

acheck("inbound unsubscribe is honored before any agent reply", async () => {
  const env = { DEFAULT_VERTICAL: SPECIALTY.verticalId, DEFAULT_TIER: "pro" };
  const service = createService(env);
  const inbound = await service.emailInbound({ from: "leaver@example.com", to: "frontdesk@example.com", subject: "unsubscribe", text: "Please unsubscribe me", deliver: false });
  assert.equal(inbound.optOut.ok, true);
  assert.equal(await service.store.isEmailOptedOut("leaver@example.com"), true);
  const again = await service.emailInbound({ from: "leaver@example.com", to: "frontdesk@example.com", subject: "hello", text: "Book me", deliver: false });
  assert.deepEqual([again.replied, again.reason], [false, "opted_out"]);
});

acheck("worker core email entrypoint parses raw mail and dedupes", async () => {
  const env = { DEFAULT_VERTICAL: SPECIALTY.verticalId, DEFAULT_TIER: "pro" };
  const raw = buildMimeMessage({ from: "patient@example.com", to: "frontdesk@example.com", subject: "Booking", text: "Can I book a cleaning?" });
  const first = await core.email({ from: "patient@example.com", to: "frontdesk@example.com", raw }, env, {});
  assert.deepEqual([first.ok, first.replied, first.delivery], [true, true, "dry-run"]);
  const second = await core.email({ from: "patient@example.com", to: "frontdesk@example.com", raw }, env, {});
  assert.equal(second.skipped, "duplicate");
});

acheck("inbound email webhook requires the shared token", async () => {
  const env = { DEFAULT_VERTICAL: SPECIALTY.verticalId, DEFAULT_TIER: "pro", WEBHOOK_TOKEN: "hook-secret" };
  const payload = JSON.stringify({ from: "patient@example.com", to: "frontdesk@example.com", subject: "Question", text: "Do you take insurance?" });
  const post = (headers, body) => core.fetch(new Request("https://example.com/webhooks/email/inbound", { method: "POST", headers, body }), env);
  assert.equal((await post({ "x-webhook-token": "wrong" }, payload)).status, 401);
  const ok = await (await post({ "x-webhook-token": "hook-secret" }, payload)).json();
  assert.deepEqual([ok.ok, ok.replied, ok.delivery.mode], [true, true, "dry-run"]);
  const duplicate = await (await post({ "x-webhook-token": "hook-secret" }, payload)).json();
  assert.equal(duplicate.duplicate, true);
  assert.equal((await post({ "x-webhook-token": "hook-secret" }, JSON.stringify({ to: "frontdesk@example.com" }))).status, 400);
});

check("encoded words decode UTF-8 Q and legacy charsets", () => {
  assert.equal(decodeEncodedWords("=?UTF-8?Q?Caf=C3=A9?="), "Café");
  assert.equal(decodeEncodedWords("=?UTF-8?B?Q2Fmw6k=?="), "Café");
  assert.equal(decodeEncodedWords("=?ISO-8859-1?B?Q2Fm6Q==?="), "Café");
});

acheck("live email providers require admin authorization", async () => {
  const env = { RESEND_API_KEY: "k", EMAIL_FROM: "desk@example.com" };
  const denied = await core.fetch(new Request("https://example.com/api/chat", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ message: "My name is Jordan, email jordan@example.com" }),
  }), env);
  assert.equal(denied.status, 401);
  const allowed = await core.fetch(new Request("https://example.com/api/chat", {
    method: "POST", headers: { "content-type": "application/json", "x-admin-token": "admin" },
    body: JSON.stringify({ message: "Hello" }),
  }), { ...env, ADMIN_TOKEN: "admin" });
  assert.equal(allowed.status, 200);
});

acheck("subject-only unsubscribe is honored", async () => {
  const env = { DEFAULT_VERTICAL: SPECIALTY.verticalId, DEFAULT_TIER: "pro" };
  const inbound = await createService(env).emailInbound({
    from: "quiet@example.com", to: "desk@example.com", subject: "unsubscribe", text: "", deliver: false,
  });
  assert.equal(inbound.optOut.ok, true);
});

acheck("failed opt-out write never confirms unsubscribe", async () => {
  const db = {
    prepare(sql) {
      return {
        bind() {
          return {
            all: async () => ({ results: [] }),
            run: async () => {
              if (/INSERT/.test(sql)) throw new Error("d1 down");
              return { success: true, changes: 1 };
            },
          };
        },
      };
    },
  };
  const inbound = await createService({ DEFAULT_VERTICAL: SPECIALTY.verticalId, DEFAULT_TIER: "pro", DB: db }).emailInbound({
    from: "cliff@example.com", to: "desk@example.com", subject: "unsubscribe", text: "unsubscribe", deliver: false,
  });
  assert.equal(inbound.replied, false);
  assert.equal(inbound.reason, "opt_out_write_failed");
  assert.notEqual(inbound.optOut.ok, true);
});

acheck("call-summary email jobs without a recipient stay dry-run", async () => {
  const service = createService({ DEFAULT_VERTICAL: SPECIALTY.verticalId, DEFAULT_TIER: "pro" });
  const summary = await service.callSummary({ transcript: [{ role: "caller", text: "I need to book a cleaning" }] });
  const emailJob = summary.jobs.find((job) => job.kind === "email");
  assert.ok(emailJob, "call summary must declare its email side effect");
  assert.deepEqual([emailJob.ok, emailJob.mode], [true, "dry-run"]);
});

acheck("inbound email does not enqueue a duplicate lead email", async () => {
  const env = { DEFAULT_VERTICAL: SPECIALTY.verticalId, DEFAULT_TIER: "pro" };
  const inbound = await createService(env).emailInbound({
    from: "jordan@example.com", to: "desk@example.com", subject: "Booking",
    text: "My name is Jordan, email jordan@example.com, can I book a cleaning?", deliver: false,
  });
  assert.equal(inbound.result.jobs.filter((job) => job.kind === "email").length, 0);
});

check("unsubscribe phrases are recognized without hijacking appointment talk", () => {
  assert.equal(isEmailOptOut("Please stop"), true);
  assert.equal(isEmailOptOut("stop please"), true);
  assert.equal(isEmailOptOut("I want to stop receiving these"), true);
  assert.equal(isEmailOptOut("stop texting me"), true);
  assert.equal(isEmailOptOut("cancel my appointment"), false);
  assert.equal(isEmailOptOut("Can I stop by tomorrow?"), false);
  assert.equal(isEmailOptOut("Please stop by tomorrow"), false);
});

check("authentication results are classified conservatively", () => {
  assert.equal(authenticationVerdict({}), "unknown");
  assert.equal(authenticationVerdict({ "authentication-results": "mx.example; spf=pass dkim=pass dmarc=pass" }), "pass");
  assert.equal(authenticationVerdict({ "authentication-results": "mx.example; spf=fail dkim=fail dmarc=fail" }), "fail");
  assert.equal(authenticationVerdict(new Headers({ "authentication-results": "mx; spf=fail dkim=pass dmarc=none" })), "pass");
});

check("list-unsubscribe mail is not treated as an autoresponder", () => {
  const raw = [
    "From: patient@example.com", "To: desk@example.com", "Subject: hi",
    "List-Unsubscribe: <mailto:unsub@example.com>", "", "Can I book?",
  ].join("\r\n");
  assert.equal(parseInboundEmail(raw).autoSubmitted, false);
});

acheck("envelope recipient wins over the To header", async () => {
  let resolved = null;
  const tenant = defaultTenant({ DEFAULT_VERTICAL: SPECIALTY.verticalId });
  const hooks = {
    tenantResolver: {
      resolveByEmail: async (email) => { resolved = email; return tenant; },
      resolveById: async () => tenant,
    },
  };
  const raw = ["From: patient@example.com", "To: header@wrong.example", "Subject: hi", "", "Can I book a cleaning?"].join("\r\n");
  await core.email({ from: "patient@example.com", to: "envelope@right.example", raw }, { DEFAULT_VERTICAL: SPECIALTY.verticalId, DEFAULT_TIER: "pro" }, {}, hooks);
  assert.equal(resolved, "envelope@right.example");
});

acheck("failed authentication results are not answered", async () => {
  const raw = [
    "From: spoof@example.com", "To: desk@example.com", "Subject: urgent",
    "", "Book me now",
  ].join("\r\n");
  const headers = new Headers({ "authentication-results": "mx.example; spf=fail dkim=fail dmarc=fail" });
  const result = await core.email({ from: "spoof@example.com", to: "desk@example.com", raw, headers }, { DEFAULT_VERTICAL: SPECIALTY.verticalId }, {});
  assert.equal(result.skipped, "authentication_failed");
});

acheck("email replies respect the side-effects authorization gate", async () => {
  const env = { DEFAULT_VERTICAL: SPECIALTY.verticalId, DEFAULT_TIER: "pro", RESEND_API_KEY: "k", EMAIL_FROM: "desk@example.com" };
  const inbound = await createService(env).emailInbound({
    from: "patient@example.com", to: "desk@example.com", subject: "Book", text: "Can I book?", sideEffectsAllowed: false,
  });
  assert.equal(inbound.delivery.mode, "suppressed");
});

acheck("mailer-daemon senders never get a reply", async () => {
  const service = createService({ DEFAULT_VERTICAL: SPECIALTY.verticalId, DEFAULT_TIER: "pro" });
  const inbound = await service.emailInbound({ from: "mailer-daemon@example.com", to: "desk@example.com", subject: "Undelivered", text: "failure notice" });
  assert.deepEqual([inbound.replied, inbound.reason], [false, "auto_submitted"]);
});

check("email hardening edge cases", () => {
  assert.equal(normalizeEmailAddress("desk@münchen.de"), "desk@xn--mnchen-3ya.de");
  assert.equal(isEmailOptOut("unsub\u200bscribe"), true);
  const longQuote = `Can you fit me in Friday?\n\nOn Tue, ${"x".repeat(300)} wrote:\n> old`;
  assert.equal(stripQuotedReply(longQuote), "Can you fit me in Friday?");
  assert.equal(emailDedupeKey({ messageId: "<ABC@Example.COM>" }), emailDedupeKey({ messageId: "<abc@example.com>" }));
  assert.notEqual(emailDedupeKey({ from: "a@b.co", text: "one" }), emailDedupeKey({ from: "a@b.co", text: "two" }));
});

acheck("email providers validate their credentials before sending", async () => {
  const missing = await deliverEmail({ EMAIL_PROVIDER: "resend" }, { to: "p@example.com", from: "d@example.com", subject: "s", text: "t" });
  assert.equal(missing.ok, false);
  assert.match(missing.reason, /provider_not_configured/);
  const noFrom = await deliverEmail({ EMAIL_PROVIDER: "resend", RESEND_API_KEY: "k" }, { to: "p@example.com", subject: "s", text: "t" });
  assert.equal(noFrom.reason, "email_from_required");
  const noDomain = await deliverEmail({ EMAIL_PROVIDER: "mailgun", MAILGUN_API_KEY: "k" }, { to: "p@example.com", from: "d@example.com", subject: "s", text: "t" });
  assert.equal(noDomain.ok, false);
});

acheck("plus-tagged addresses inherit the base opt-out", async () => {
  const store = createStore({});
  await store.addEmailOptOut("patient@example.com", "test");
  assert.equal(await store.isEmailOptedOut("patient+promo@example.com"), true);
});

acheck("specialty emergencies enqueue an escalation side effect", async () => {
  const service = createService({ DEFAULT_VERTICAL: SPECIALTY.verticalId, DEFAULT_TIER: "pro" }, { decide: specialtyDecide });
  const urgent = SPECIALTY.scenario[0];
  const result = await service.chat({ message: urgent.message, tierId: "pro", now: new Date(urgent.at || "2026-11-27T20:30:00").toISOString() });
  assert.equal(result.priority, "urgent");
  assert.ok(result.jobs.some((job) => job.kind === "escalation"), "urgent specialty turns must page on-call");
});

acheck("failed email delivery is not reported as a reply", async () => {
  const env = { DEFAULT_VERTICAL: SPECIALTY.verticalId, DEFAULT_TIER: "pro", EMAIL_PROVIDER: "resend", RESEND_API_KEY: "k" };
  const inbound = await createService(env).emailInbound({ from: "patient@example.com", to: "desk@example.com", subject: "Book", text: "Can I book?" });
  assert.equal(inbound.replied, false);
  assert.equal(inbound.delivery.ok, false);
  assert.equal(inbound.delivery.reason, "email_from_required");
});

acheck("chat STOP persists the SMS opt-out", async () => {
  const service = createService({ DEFAULT_VERTICAL: SPECIALTY.verticalId, DEFAULT_TIER: "pro" });
  const result = await service.chat({ message: "STOP", phone: "512-555-0100" });
  assert.equal(result.intent, "opt_out");
  assert.equal(await service.store.isOptedOut("512-555-0100"), true);
});

acheck("unknown API paths keep the JSON 404 contract", async () => {
  const assets = {
    fetch: async (request) => new URL(request.url).pathname === "/"
      ? new Response("index", { status: 200 })
      : new Response("missing", { status: 404 }),
  };
  const api = await core.fetch(new Request("https://example.com/api/typo"), { ASSETS: assets });
  assert.equal(api.status, 404);
  assert.equal((await api.json()).error, "not_found");
  const page = await core.fetch(new Request("https://example.com/some-page"), { ASSETS: assets });
  assert.equal(page.status, 200);
});

acheck("chat API never returns the raw tenant configuration", async () => {
  const env = { DB: fakeD1({ id: [TENANT_ROW] }) };
  const response = await core.fetch(new Request("https://example.com/api/chat", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ message: "hi", tenantId: "t_bright" }),
  }), env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.context.tenant.id, "t_bright");
  assert.equal(Object.hasOwn(body.context.tenant, "promptOverride"), false);
  assert.equal(JSON.stringify(body).includes("Always confirm insurance"), false);
});

acheck("chat API ignores a raw tenant object in the body", async () => {
  const response = await core.fetch(new Request("https://example.com/api/chat", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ message: "hi", tenant: { id: "attacker-tenant", tierId: "custom" } }),
  }), {});
  const body = await response.json();
  assert.notEqual(body.context.tenant.id, "attacker-tenant");
});

await asyncChain;
console.log(`\n${passed} checks passed`);
if (failures.length) {
  console.error(`${failures.length} checks failed`);
  for (const failure of failures) console.error(`- ${failure.name}: ${failure.error.stack || failure.error.message}`);
  process.exit(1);
}
