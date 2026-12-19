/**
 * Specialty hook verification suite.
 * Runs under plain Node: no cloudflare: imports are loaded.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import hooks, { SPECIALTY } from "../src/specialty.mjs";
import { createService } from "../src/service.mjs";
import { complianceForTenant } from "../src/compliance.mjs";
import core, { routeMap } from "../src/worker-core.mjs";
import { renderEmail } from "../src/email.mjs";
import { resolveVertical } from "../src/verticals.mjs";

const DEMO_NOW = process.env.DEMO_NOW || "2026-11-27T20:30:00";
const META = hooks.status({ now: new Date(DEMO_NOW) });
const COMPLIANCE = complianceForTenant({ state: "CA", recordingEnabled: true });
const PORT = Number(process.env.SPECIALTY_TEST_PORT || 8791);

let passed = 0;
const failures = [];
const chain = { p: Promise.resolve() };

function check(name, fn) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); }
  catch (error) { failures.push({ name, error }); console.error(`FAIL  ${name}: ${error.message}`); }
}
function acheck(name, fn) {
  chain.p = chain.p.then(async () => {
    try { await fn(); passed += 1; console.log(`  ok  ${name}`); }
    catch (error) { failures.push({ name, error }); console.error(`FAIL  ${name}: ${error.message}`); }
  });
  return chain.p;
}
function ctxFor(message, overrides = {}) {
  return {
    message, channel: "chat", greeting: "", compliance: COMPLIANCE, tenant: null,
    tierId: META.defaultTier, verticalId: META.vertical,
    now: new Date(overrides.at || DEMO_NOW), ...overrides,
  };
}

console.log(`Specialty verification: ${SPECIALTY.name}\n`);

check("specialty exposes hook map, capacity and references", () => {
  assert.equal(META.id, SPECIALTY.id);
  assert.equal(META.vertical, SPECIALTY.verticalId);
  for (const hook of ["beforeCallStart", "onCallStart", "onTurn", "onCallEnd", "onInterrupt", "afterTranscribe", "beforeSynthesize", "afterSynthesize"]) {
    assert.ok(META.hooks.includes(hook), `missing hook ${hook}`);
  }
  assert.ok(Object.keys(META.capacity).length >= 4);
  assert.ok(META.references.length >= 2);
  assert.ok(routeMap().includes("GET  /api/specialty"));
});

check("every scenario resolves to its expected intent and priority", () => {
  for (const item of SPECIALTY.scenario) {
    const result = hooks.decide(item.message, ctxFor(item.message, { at: item.at }));
    assert.ok(result, `no rule for ${item.message}`);
    assert.equal(result.intent, item.expectIntent, `intent mismatch: ${item.message}`);
    assert.equal(result.priority, item.expectPriority, `priority mismatch: ${item.message}`);
    assert.ok(result.events.some((event) => event.type !== "compliance"), `no specialty events: ${item.message}`);
  }
});

check("niche rules beat generic booking fallback", () => {
  const first = SPECIALTY.scenario[0];
  const result = hooks.decide(first.message, ctxFor(first.message, { at: first.at }));
  assert.equal(result.ruleId, result.intent);
  assert.notEqual(result.ruleId, "generic_booking");
});

check("tier gate preserves Starter package limits", () => {
  const bookingScenario = SPECIALTY.scenario.find((item) => {
    const pro = hooks.decide(item.message, ctxFor(item.message, { at: item.at }));
    return Boolean(pro?.booking);
  });
  assert.ok(bookingScenario, "at least one scenario must request a booking");
  const starter = hooks.decide(bookingScenario.message, ctxFor(bookingScenario.message, { at: bookingScenario.at, tierId: "starter" }));
  assert.equal(starter.booking, null);
  assert.ok(starter.events.some((event) => event.type === "feature_gate"));
  assert.equal(starter.jobs.some((job) => job.kind === "calendar"), false);
});

check("voice hook outputs are deterministic and structured", () => {
  assert.equal(hooks.beforeCallStart({ id: "c1" }), true);
  const start = hooks.onCallStart({ channel: "voice", now: new Date(DEMO_NOW) });
  assert.equal(start.statePatch.specialtyId, SPECIALTY.id);
  assert.ok(start.addendum);
  assert.equal(hooks.afterTranscribe("  hello   world  "), "hello world");
  assert.equal(hooks.beforeSynthesize("  spoken text "), "spoken text");
  assert.equal(hooks.onInterrupt({ priority: "urgent" }).statePatch.priority, "urgent");
  assert.equal(hooks.onCallEnd({ priority: "high" }).addendum.specialty, SPECIALTY.id);
  assert.ok(hooks.onStateChanged({}, "test").log.hook === "onStateChanged");
  assert.equal(hooks.scheduleDescriptor().callback.length > 0, true);
});

acheck("service chat uses specialty rules without duplicate provider jobs", async () => {
  const service = createService({}, { decide: hooks.decide, specialtyHooks: hooks });
  for (const item of SPECIALTY.scenario) {
    const result = await service.chat({ message: item.message, now: new Date(item.at || DEMO_NOW).toISOString(), tierId: META.defaultTier, phone: "512-555-0199" });
    assert.equal(result.intent, item.expectIntent, `service intent mismatch: ${item.message}`);
    assert.equal(result.specialty.id, SPECIALTY.id);
    assert.equal(result.jobs.filter((job) => job.kind === "calendar").length <= 1, true);
    assert.equal(result.jobs.filter((job) => job.kind === "crm").length <= 1, true);
    assert.match(result.text, /A\.I\./);
  }
  await service.clear();
});

acheck("worker-core exposes /api/specialty through injected hooks", async () => {
  const request = new Request("https://example.com/api/specialty");
  const response = await core.fetch(request, {}, {}, {
    decide: hooks.decide, specialty: hooks, specialtyStatus: () => hooks.status({ now: new Date(DEMO_NOW) }),
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.id, SPECIALTY.id);
});

async function waitFor(url, tries = 50) {
  let last;
  for (let i = 0; i < tries; i += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
      last = new Error(`HTTP ${response.status}`);
    } catch (error) { last = error; }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw last || new Error("demo server did not start");
}

acheck("live credential-free demo serves specialty scenario + hook trace", async () => {
  const child = spawn(process.execPath, ["tools/demo-server.mjs"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: { ...process.env, PORT: String(PORT), DEMO_NOW },
    stdio: "ignore",
  });
  try {
    const base = `http://127.0.0.1:${PORT}`;
    const health = await (await waitFor(`${base}/api/health`)).json();
    assert.equal(health.specialty.id, SPECIALTY.id);
    const meta = await (await fetch(`${base}/api/specialty`)).json();
    assert.equal(meta.scenarios.length, SPECIALTY.scenario.length);
    const chat = await (await fetch(`${base}/api/chat`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: SPECIALTY.scenario[0].message, now: new Date(SPECIALTY.scenario[0].at || DEMO_NOW).toISOString(), tierId: META.defaultTier }),
    })).json();
    assert.equal(chat.intent, SPECIALTY.scenario[0].expectIntent);
    const voice = await (await fetch(`${base}/api/voice/connect`, {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}",
    })).json();
    assert.equal(voice.hookTrace.length, 5);
    assert.equal(voice.specialty.id, SPECIALTY.id);
    const seeded = await (await fetch(`${base}/api/demo/seed`, {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}",
    })).json();
    assert.equal(seeded.seeded, SPECIALTY.scenario.length);
  } finally {
    child.kill("SIGTERM");
  }
});

check("specialty script pack covers chat, voice and email channels", () => {
  assert.deepEqual(Object.keys(SPECIALTY.scripts).sort(), ["chat", "email", "voice"]);
  for (const channel of ["chat", "voice", "email"]) {
    assert.ok(Object.keys(SPECIALTY.scripts[channel]).length >= 2, `missing ${channel} scripts`);
  }
  assert.ok(META.scripts.channels.includes("email"));
});

check("channel-specific rule copy is used for email", () => {
  const rule = SPECIALTY.rules.find((item) => item.replyByChannel?.email && item.replyByChannel?.chat);
  assert.ok(rule, "at least one rule must define channel copy");
  const message = SPECIALTY.scenario.find((item) => hooks.decide(item.message, ctxFor(item.message))?.ruleId === rule.id)?.message;
  assert.ok(message, `no scenario reaches ${rule.id}`);
  const email = hooks.decide(message, ctxFor(message, { channel: "email" }));
  const chat = hooks.decide(message, ctxFor(message, { channel: "chat" }));
  assert.equal(email.replyText, rule.replyByChannel.email);
  assert.equal(chat.replyText, rule.replyByChannel.chat);
  assert.notEqual(rule.replyByChannel.email, rule.replyByChannel.chat);
});

check("specialty email templates are field-specific", () => {
  const vertical = resolveVertical(SPECIALTY.verticalId);
  for (const key of ["new_lead", "booking_confirmation", "follow_up", "emergency_handoff"]) {
    assert.ok(SPECIALTY.emailTemplates[key], `specialty must define ${key}`);
    const rendered = renderEmail({ template: key, data: { name: "Sam" }, vertical, specialty: SPECIALTY });
    assert.match(rendered.subject, new RegExp(vertical.businessName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `subject for ${key} names the business`);
  }
});

await chain.p;

console.log(`\n${passed} checks passed`);
if (failures.length) {
  for (const failure of failures) console.error(`FAILED ${failure.name}: ${failure.error.stack || failure.error.message}`);
  process.exit(1);
}
