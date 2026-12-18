/**
 * Cloudflare Agents implementation for the turnkey receptionist.
 *
 * One Worker and one Agent class serve every client. Tenant prompts, business
 * hours, tier, compliance policy and calendar secret reference are resolved
 * from D1 using the inbound To number; secrets remain in Worker bindings.
 *
 * Design notes:
 * - Deterministic business logic in receptionist.mjs is the source of truth.
 * - The model is only used for optional phrasing, never for facts or actions.
 * - Voice is the same agent class exposed to browser WebRTC, Twilio Media
 *   Streams and Telnyx WebRTC. Telephony audio must be PCM/mulaw compatible;
 *   that is why ElevenLabs TTS is configured with outputFormat "pcm_16000"
 *   when credentials are present. Workers AI TTS is MP3 and is used only for
 *   the browser voice path.
 */

import { Agent } from "agents";
import { withVoice, WorkersAIFluxSTT, WorkersAITTS } from "agents/voice";
import { ElevenLabsSTT, ElevenLabsTTS } from "@cloudflare/voice-elevenlabs";

import { answer, createCallSummary, detectIntent } from "./receptionist.mjs";
import { buildAgentSystemPrompt, buildGroundedMessage } from "./prompt.mjs";
import { resolveTier } from "./tiers.mjs";
import { resolveVertical } from "./verticals.mjs";
import { routeInquiry } from "./routing.mjs";
import { createTenantResolver, calendarCredentialStatus } from "./tenants.mjs";
import { complianceForTenant, composeGreeting } from "./compliance.mjs";
import { phraseWithModel } from "./phrasing.mjs";
import { agentCatalog } from "./agent-meta.mjs";
import specialtyHooks from "./specialty.mjs";

export { phraseWithModel, agentCatalog };

const DEFAULT_HISTORY_LIMIT = 30;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function log(env, event, detail = {}) {
  console.log(JSON.stringify({ product: "ai-receptionist", event, ...detail }));
}

function keytermsFor(vertical) {
  return [...vertical.services.map((service) => service.name), vertical.businessName];
}

function agentIdentity(ctx) {
  return String(ctx?.id?.name || ctx?.id?.toString?.() || "default");
}

export function makeVoiceProviders(env = {}, verticalId = "dental") {
  const vertical = resolveVertical(verticalId);
  const keyterms = keytermsFor(vertical);
  const hasElevenLabs = Boolean(env.ELEVENLABS_API_KEY);
  const hasWorkersAI = Boolean(env.AI);

  const transcriber = hasElevenLabs
    ? new ElevenLabsSTT({
        apiKey: env.ELEVENLABS_API_KEY,
        languageCode: "en",
        keyterms,
      })
    : hasWorkersAI
      ? new WorkersAIFluxSTT(env.AI, { keyterms })
      : null;

  const tts = hasElevenLabs
    ? new ElevenLabsTTS({
        apiKey: env.ELEVENLABS_API_KEY,
        voiceId: env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM",
        outputFormat: "pcm_16000",
      })
    : hasWorkersAI
      ? new WorkersAITTS(env.AI, { model: env.TTS_MODEL || "@cf/deepgram/aura-1" })
      : null;

  return { transcriber, tts, mode: hasElevenLabs ? "elevenlabs-pcm" : hasWorkersAI ? "workers-ai-mp3" : "text-only" };
}

/** Text/chat agent. HTTP endpoints are mounted via routeAgentRequest(). */
export class ReceptionistAgent extends Agent {
  initialState = {
    verticalId: "dental",
    tierId: "starter",
    tenantId: "default",
    toNumber: "",
    sessionId: "agent",
    history: [],
    events: [],
  };

  constructor(ctx, env) {
    super(ctx, env);
    this.tenantResolver = createTenantResolver(env);
  }

  async tenantFor(body = {}) {
    if (body.toNumber || body.to) return this.tenantResolver.resolveByToNumber(body.toNumber || body.to);
    if (body.tenantId || body.tenantSlug) return this.tenantResolver.resolveById(body.tenantId || body.tenantSlug);
    if (this.state.toNumber) return this.tenantResolver.resolveByToNumber(this.state.toNumber);
    if (this.state.tenantId && this.state.tenantId !== "default") return this.tenantResolver.resolveById(this.state.tenantId);
    return this.tenantResolver.resolveByToNumber("");
  }

  async onRequest(request) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname.endsWith("/state")) {
      const tenant = await this.tenantFor();
      const compliance = complianceForTenant(tenant);
      return json({
        state: this.state,
        tenant,
        compliance,
        calendar: calendarCredentialStatus(tenant, this.env),
        prompt: buildAgentSystemPrompt(this.state.verticalId, this.state.tierId, { tenant, compliance }),
        specialty: specialtyHooks.status({ now: new Date() }),
      });
    }

    if (request.method === "POST" && url.pathname.endsWith("/configure")) {
      const body = await request.json().catch(() => ({}));
      const tenant = await this.tenantFor(body);
      this.setState({
        ...this.state,
        verticalId: body.verticalId || tenant.verticalId || this.state.verticalId,
        tierId: body.tierId || tenant.tierId || this.state.tierId,
        tenantId: tenant.id || "default",
        toNumber: body.toNumber || body.to || tenant.toNumber || this.state.toNumber,
        sessionId: body.sessionId || this.state.sessionId,
      });
      return json({ state: this.state, tenantId: tenant.id || "default", compliance: complianceForTenant(tenant) });
    }

    if (request.method === "POST" && (url.pathname.endsWith("/chat") || url.pathname === "/")) {
      const body = await request.json().catch(() => ({}));
      const tenant = await this.tenantFor(body);
      const compliance = complianceForTenant(tenant);
      const message = String(body.message || "");
      const verticalId = body.verticalId || tenant.verticalId || this.state.verticalId;
      const tierId = body.tierId || tenant.tierId || this.state.tierId;
      const greeting = composeGreeting(tenant.greetingOverride || resolveVertical(verticalId).greeting, compliance, "chat");
      const specialized = specialtyHooks.decide(message, {
        message, channel: "chat", greeting, compliance, tenant, tierId, verticalId,
        now: body.now ? new Date(body.now) : new Date(),
        sessionId: body.sessionId || this.state.sessionId,
      });
      const result = specialized || answer({
        message,
        verticalId,
        tierId,
        sessionId: body.sessionId || this.state.sessionId,
        channel: "chat",
        tenant,
        compliance,
      });
      const spoken = await phraseWithModel(this.env, result, verticalId, { tenant, compliance, tierId });
      this.setState({
        ...this.state,
        verticalId,
        tierId,
        tenantId: tenant.id || "default",
        history: [...this.state.history, { role: "caller", text: message }, { role: "agent", text: spoken }].slice(-DEFAULT_HISTORY_LIMIT),
        events: [...this.state.events, ...result.events].slice(-DEFAULT_HISTORY_LIMIT),
        priority: result.priority || "normal",
        lane: result.ruleId || "fallback",
      });
      return json({ ...result, text: spoken, agentState: this.state, specialty: specialized ? { id: specialized.specialty, ruleId: specialized.ruleId } : null });
    }

    return json({ error: "not_found", path: url.pathname }, 404);
  }

  onStateChanged(state, source) {
    const result = specialtyHooks.onStateChanged(state, source);
    if (result?.log) log(this.env, "agent_state_changed", result.log);
  }
}

const VoiceAgentBase = withVoice(Agent);

/** Shared voice agent for Twilio Media Streams, Telnyx WebRTC and browser clients. */
export class PhoneReceptionistAgent extends VoiceAgentBase {
  initialState = {
    verticalId: "dental",
    tierId: "pro",
    tenantId: "default",
    toNumber: "",
    sessionId: "phone",
    history: [],
    events: [],
  };

  constructor(ctx, env) {
    super(ctx, env);
    this.tenantResolver = createTenantResolver(env);
    const providers = makeVoiceProviders(env, env.DEFAULT_VERTICAL || "dental");
    this.transcriber = providers.transcriber;
    this.tts = providers.tts;
    this.voiceMode = providers.mode;
  }

  async tenantFor() {
    const identity = agentIdentity(this.ctx);
    const toNumber = this.state.toNumber || identity;
    if (this.state.tenantId && this.state.tenantId !== "default" && !toNumber) {
      return this.tenantResolver.resolveById(this.state.tenantId);
    }
    return this.tenantResolver.resolveByToNumber(toNumber);
  }

  beforeCallStart(connection) {
    return specialtyHooks.beforeCallStart(connection, { specialty: specialtyHooks });
  }

  async onCallStart(connection) {
    const start = specialtyHooks.onCallStart({ channel: "voice", now: new Date(), tenant: await this.tenantFor() });
    const tenant = await this.tenantFor();
    const compliance = complianceForTenant(tenant);
    const greeting = compliance.aiDisclosureRequired || compliance.needsExplicitConsent
      ? `${compliance.aiDisclosureRequired ? compliance.aiDisclosureText : ""} ${compliance.needsExplicitConsent ? compliance.recordingDisclaimer : ""}`.trim()
      : "";
    this.setState({
      ...this.state,
      tenantId: tenant.id || "default",
      toNumber: tenant.toNumber || agentIdentity(this.ctx),
      verticalId: tenant.verticalId || this.state.verticalId,
      tierId: tenant.tierId || this.state.tierId,
      announcedGreeting: greeting,
    });
    const announced = [greeting, start?.addendum].filter(Boolean).join(" ");
    if (announced) this.saveMessage("assistant", announced);
    this.setState({ ...this.state, ...(start?.statePatch || {}) });
    log(this.env, "voice_call_start", {
      connectionId: connection?.id || null,
      tenant: tenant.id || "default",
      to: tenant.toNumber || agentIdentity(this.ctx),
      disclosure: compliance.aiDisclosureRequired,
      consent: compliance.recordingConsentModel,
      specialty: specialtyHooks.status({ now: new Date() }).id,
    });
    return start;
  }

  onInterrupt(connection) {
    return specialtyHooks.onInterrupt({ connection, lane: this.state.lane, priority: this.state.priority });
  }

  async onTurn(transcript, context) {
    const started = Date.now();
    const tenant = await this.tenantFor();
    const compliance = complianceForTenant(tenant);
    const verticalId = tenant.verticalId || this.state.verticalId || this.env.DEFAULT_VERTICAL || "dental";
    const tierId = tenant.tierId || this.state.tierId || (this.env.DEFAULT_TIER === "starter" ? "starter" : "pro");
    const cleanTranscript = specialtyHooks.afterTranscribe(transcript, context.connection);
    if (!cleanTranscript) return "";
    const specialized = specialtyHooks.decide(cleanTranscript, {
      message: cleanTranscript, channel: "voice", greeting: "", compliance, tenant, tierId, verticalId,
      now: new Date(), lane: this.state.lane, priority: this.state.priority,
      sessionId: this.state.sessionId || `phone-${context.connection?.id || agentIdentity(this.ctx)}`,
    });
    const result = specialized || answer({
      message: cleanTranscript,
      verticalId,
      tierId,
      sessionId: this.state.sessionId || `phone-${context.connection?.id || agentIdentity(this.ctx)}`,
      channel: "voice",
      tenant,
      compliance,
    });
    const phrased = await phraseWithModel(this.env, result, verticalId, { tenant, compliance, tierId });
    const spoken = specialtyHooks.beforeSynthesize(phrased, context.connection) || "";
    this.setState({
      ...this.state,
      tenantId: tenant.id || "default",
      toNumber: tenant.toNumber || this.state.toNumber,
      verticalId,
      tierId,
      history: [...this.state.history, { role: "caller", text: transcript }, { role: "agent", text: spoken }].slice(-DEFAULT_HISTORY_LIMIT),
      events: [...this.state.events, ...result.events].slice(-DEFAULT_HISTORY_LIMIT),
      lane: result.ruleId || this.state.lane || "fallback",
      priority: result.priority || this.state.priority || "normal",
    });

    if (this.env.SIDE_EFFECTS && result.events.length) {
      for (const event of result.events) {
        try {
          await this.env.SIDE_EFFECTS.send({ type: "event", payload: { ...event, tenantId: tenant.id, verticalId, tierId } });
        } catch (error) {
          log(this.env, "queue_send_failed", { reason: String(error?.message || error) });
        }
      }
    }

    log(this.env, "voice_turn", {
      intent: result.intent,
      events: result.events.map((event) => event.type),
      tenant: tenant.id || "default",
      to: tenant.toNumber || null,
      latencyMs: Date.now() - started,
      mode: this.voiceMode,
      specialty: specialized?.specialty || "fallback",
    });
    return spoken;
  }

  async onCallEnd(connection) {
    const tenant = await this.tenantFor();
    const compliance = complianceForTenant(tenant);
    const summary = createCallSummary({
      verticalId: this.state.verticalId,
      tierId: this.state.tierId,
      transcript: this.state.history,
      tenant,
      compliance,
    });
    const ended = specialtyHooks.onCallEnd({ ...this.state, summary, tenant, compliance });
    const enrichedSummary = { ...summary, specialty: ended.addendum };
    this.setState({ ...this.state, lastSummary: enrichedSummary });
    log(this.env, "voice_call_end", {
      summaryId: summary.id, tenant: tenant.id || "default", connectionId: connection?.id || null,
      specialty: specialtyHooks.status({ now: new Date() }).id,
    });
    return ended;
  }

  afterTranscribe(transcript, connection) {
    return specialtyHooks.afterTranscribe(transcript, connection);
  }

  beforeSynthesize(text, connection) {
    return specialtyHooks.beforeSynthesize(text, connection);
  }

  afterSynthesize(audio, text, connection) {
    return audio;
  }

  onStateChanged(state, source) {
    const result = specialtyHooks.onStateChanged(state, source);
    if (result?.log) log(this.env, "agent_state_changed", result.log);
  }
}
