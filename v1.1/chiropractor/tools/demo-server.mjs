/**
 * Credential-free Node demo server for the live "trojan horse" receptionist.
 * It mirrors the Worker API using the same service layer, but never sends a
 * real SMS, email, CRM update or calendar invite unless credentials exist in
 * the environment (the default demo intentionally uses dry-run adapters).
 */

import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createService } from "../src/service.mjs";
import { integrationMatrix } from "../src/architecture.mjs";
import { providerStatus } from "../src/integrations.mjs";
import { pricingSummary, TIERS } from "../src/tiers.mjs";
import { resolveVertical, verticalList } from "../src/verticals.mjs";
import { complianceForTenant, composeGreeting } from "../src/compliance.mjs";
import { agentCatalog } from "../src/agent-meta.mjs";
import specialtyHooks from "../src/specialty.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(root, "public");
const port = Number(process.env.PORT || 8787);
const tomorrow = new Date();
tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
const DEMO_NOW = process.env.DEMO_NOW || `${tomorrow.toISOString().slice(0, 10)}T10:30:00`;
const service = createService({}, { decide: specialtyHooks.decide, specialtyHooks });

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function json(res, data, status = 200) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "access-control-allow-origin": "*",
    "x-product": "ai-receptionist-specialty-demo",
  });
  res.end(body);
}

async function body(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { return { __invalidJson: true }; }
}

async function serveStatic(req, res, pathname) {
  const relative = pathname === "/" ? "index.html" : decodeURIComponent(pathname).replace(/^\/+/, "");
  const target = path.resolve(publicDir, relative);
  if (target !== publicDir && !target.startsWith(`${publicDir}${path.sep}`)) return json(res, { error: "forbidden" }, 403);
  try {
    const info = await stat(target);
    if (!info.isFile()) throw new Error("not a file");
    const content = await readFile(target);
    res.writeHead(200, {
      "content-type": MIME[path.extname(target)] || "application/octet-stream",
      "content-length": content.length,
      "cache-control": "no-store",
    });
    res.end(content);
  } catch {
    if (path.extname(target)) return json(res, { error: "not_found", path: pathname }, 404);
    const fallback = await readFile(path.join(publicDir, "index.html"));
    res.writeHead(200, { "content-type": MIME[".html"], "content-length": fallback.length });
    res.end(fallback);
  }
}

async function handle(req, res) {
  const url = new URL(req.url || "/", `http://localhost:${port}`);
  const pathname = url.pathname;

  if (req.method === "GET" && pathname === "/api/health") {
    return json(res, {
      ok: true,
      mode: "credential-free-demo",
      version: "1.2.0",
      routes: ["chat", "missed-call", "call-summary", "routing", "demo/seed", "events", "voice/connect"],
      verticals: verticalList().map((item) => item.id),
      tiers: TIERS.map((tier) => tier.id),
      agents: agentCatalog(),
      specialty: specialtyHooks.status({ now: new Date(DEMO_NOW) }),
      providers: providerStatus({}),
      time: new Date().toISOString(),
    });
  }

  if (req.method === "GET" && pathname === "/api/verticals") return json(res, { verticals: verticalList() });
  if (req.method === "GET" && pathname === "/api/tiers") return json(res, { tiers: pricingSummary(), full: TIERS });
  if (req.method === "GET" && pathname === "/api/integrations") return json(res, integrationMatrix());
  if (req.method === "GET" && pathname === "/api/specialty") return json(res, specialtyHooks.status({ now: new Date(DEMO_NOW) }));
  if (req.method === "GET" && pathname === "/api/events") {
    return json(res, { events: await service.events(Number(url.searchParams.get("limit")) || 200) });
  }
  if (req.method === "GET" && pathname === "/api/demo") {
    return json(res, {
      trojanHorse: true,
      pitch: "Looks like a normal front-desk chat. Reveals lead capture, CRM payload, booking hold, SMS and summary afterwards.",
      reveal: ["lead", "faq", "booking", "escalation", "crm", "email", "calendar", "sms", "call_summary"],
    });
  }

  if (req.method === "POST" && pathname === "/api/chat") {
    const input = await body(req);
    if (input.__invalidJson) return json(res, { error: "invalid_json" }, 400);
    return json(res, await service.chat({ now: DEMO_NOW, ...input }));
  }

  if (req.method === "POST" && pathname === "/api/missed-call") {
    return json(res, await service.missedCall(await body(req)));
  }

  if (req.method === "POST" && pathname === "/api/call-summary") {
    return json(res, await service.callSummary(await body(req)));
  }

  if (req.method === "POST" && pathname === "/api/routing") {
    return json(res, await service.routing(await body(req)));
  }

  if (req.method === "POST" && pathname === "/api/admin/clear") {
    if (process.env.DEMO_ADMIN_TOKEN && req.headers["x-admin-token"] !== process.env.DEMO_ADMIN_TOKEN) {
      return json(res, { error: "unauthorized" }, 401);
    }
    await service.clear();
    return json(res, { ok: true, cleared: true, note: "local demo only" });
  }

  if (req.method === "POST" && pathname === "/api/voice/connect") {
    const input = await body(req);
    const meta = specialtyHooks.status({ now: new Date(DEMO_NOW) });
    const scenario = meta.scenarios.find((item) => item.at) || meta.scenarios[0];
    const now = new Date(scenario.at || input.now || DEMO_NOW);
    const compliance = complianceForTenant({});
    const greeting = composeGreeting(resolveVertical(meta.vertical).greeting, compliance, "voice");
    const start = specialtyHooks.onCallStart({ channel: "voice", now, tenant: null, compliance });
    const turn = specialtyHooks.decide(scenario.message, {
      message: scenario.message, channel: "voice", greeting, compliance,
      tierId: input.tierId || meta.defaultTier,
      verticalId: meta.vertical, now,
    });
    const interrupted = specialtyHooks.onInterrupt({ priority: turn?.priority });
    const spoken = specialtyHooks.beforeSynthesize(turn?.text || "");
    const ended = specialtyHooks.onCallEnd({ lane: turn?.ruleId, priority: turn?.priority });
    const summary = await service.callSummary({
      verticalId: meta.vertical,
      tierId: input.tierId || meta.defaultTier,
      transcript: [
        { role: "caller", text: scenario.message },
        { role: "agent", text: spoken },
      ],
      outcome: { text: scenario.note },
      sessionId: "demo-voice",
      now: now.toISOString(),
    });
    return json(res, {
      ok: true,
      mode: "simulated-voice",
      specialty: specialtyHooks.status({ now }),
      spokenGreeting: [greeting, start?.addendum].filter(Boolean).join(" "),
      hookTrace: [
        { hook: "onCallStart", result: { ...start, spokenGreeting: [greeting, start?.addendum].filter(Boolean).join(" ") } },
        { hook: "afterTranscribe", result: specialtyHooks.afterTranscribe(scenario.message) },
        { hook: "onTurn/specialty", result: { intent: turn?.intent, priority: turn?.priority, ruleId: turn?.ruleId, jobs: (turn?.jobs || []).map((job) => job.kind) } },
        { hook: "beforeSynthesize", result: spoken },
        { hook: "onCallEnd", result: { ...ended, interruptStatePatch: interrupted?.statePatch || null } },
      ],
      transport: "Browser WebRTC / Twilio Media Streams / Telnyx WebRTC",
      stt: "Workers AI Flux or ElevenLabs Scribe",
      tts: "Workers AI Aura (browser) or ElevenLabs PCM (telephony)",
      token: "demo-token-not-a-real-credential",
      transcript: [`Caller: ${scenario.message}`, `A.I.: ${spoken}`],
      summary: summary.summary,
      jobs: [...(turn?.jobs || []), ...summary.jobs],
      now: now.toISOString(),
    });
  }

  if (req.method === "POST" && pathname === "/api/demo/seed") {
    const input = await body(req);
    const now = new Date(input.now || DEMO_NOW);
    const meta = specialtyHooks.status({ now });
    const turns = [];
    for (const item of meta.scenarios) {
      const result = await service.chat({
        message: item.message,
        now: new Date(item.at || now).toISOString(),
        phone: "512-555-0199",
        verticalId: meta.vertical,
        tierId: input.tierId || meta.defaultTier,
        sessionId: "specialty-demo",
      });
      turns.push({
        ...item, intent: result.intent, priority: result.priority, text: result.text,
        specialty: result.specialty, events: result.events, jobs: result.jobs,
      });
    }
    return json(res, {
      seeded: turns.length,
      specialty: meta,
      turns,
      events: await service.events(100),
      note: turns.some((turn) => turn.intent === "opt_out") ? "Opt-out handled without further SMS." : undefined,
    });
  }

  return serveStatic(req, res, pathname);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((error) => {
    const id = globalThis.crypto?.randomUUID?.() || `demo-${Date.now()}`;
    console.error(JSON.stringify({ event: "demo_error", requestId: id, reason: String(error?.message || error) }));
    json(res, { error: "internal_error", requestId: id }, 500);
  });
});

server.listen(port, "127.0.0.1", () => {
  const actualPort = server.address()?.port || port;
  console.log(`${specialtyHooks.status().name} demo: http://localhost:${actualPort}`);
  console.log("Mode: credential-free dry-run (no real phone, email, CRM or calendar calls)");
});

function shutdown() {
  const timer = setTimeout(() => process.exit(0), 1000);
  timer.unref();
  server.close(() => {
    clearTimeout(timer);
    process.exit(0);
  });
}

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
