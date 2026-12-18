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
  deliverSms, providerStatus, verifySharedToken, verifyStripeSignature,
  verifyTelnyxSignature, verifyTwilioSignature,
} from "../src/integrations.mjs";
import { createStore } from "../src/store.mjs";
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
  composeGreeting, evaluateRecordingConsent, complianceEvents, normalizeJurisdiction,
} from "../src/compliance.mjs";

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

console.log("AI Receptionist verification suite v1.0.0\n");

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
  assert.equal(handleMissedCall({ tierId: "starter", phone: "STOP" }).sent, false);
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
  assert.equal(matrix.adapters.length, 13);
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
    { DB: fakeD1({ phone: [TENANT_ROW] }), BRIGHT_CALENDAR_KEY: "do-not-print" },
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

await asyncChain;
console.log(`\n${passed} checks passed`);
if (failures.length) {
  console.error(`${failures.length} checks failed`);
  for (const failure of failures) console.error(`- ${failure.name}: ${failure.error.stack || failure.error.message}`);
  process.exit(1);
}
