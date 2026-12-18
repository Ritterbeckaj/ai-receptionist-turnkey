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
import { hasFeature, resolveTier } from "./tiers.mjs";
import { resolveVertical } from "./verticals.mjs";
import { routeInquiry } from "./routing.mjs";
import { createTenantResolver, calendarCredentialStatus } from "./tenants.mjs";
import { applyRecordingConsent, complianceForTenant, composeGreeting, consentFilteredJobs } from "./compliance.mjs";
import { safeEqual } from "./integrations.mjs";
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

function agentAdminAuthorized(request, env) {
  if (env.ALLOW_UNAUTHENTICATED_AGENT_ADMIN === "true" || env.ALLOW_UNAUTHENTICATED_ADMIN === "true") return true;
  if (!env.ADMIN_TOKEN) return false;
  const header = request.headers.get("x-admin-token") || "";
  const query = new URL(request.url).searchParams.get("token") || "";
  return safeEqual(header || query, env.ADMIN_TOKEN);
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
      if (!agentAdminAuthorized(request, this.env)) return json({ error: "unauthorized" }, 401);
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
      if (!agentAdminAuthorized(request, this.env)) return json({ error: "unauthorized" }, 401);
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
      return json({ ...result, text: spoken, specialty: specialized ? { id: specialized.specialty, ruleId: specialized.ruleId } : null });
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
    this.providerVertical = env.DEFAULT_VERTICAL || "dental";
  }

  async tenantFor() {
    const identity = agentIdentity(this.ctx);
    const toNumber = this.state.toNumber || identity;
    if (this.state.tenantId && this.state.tenantId !== "default" && !toNumber) {
      return this.tenantResolver.resolveById(this.state.tenantId);
    }
    return this.tenantResolver.resolveByToNumber(toNumber);
  }

  async ensureProviders(verticalId = "dental") {
    const id = String(verticalId || "dental");
    if (id === this.providerVertical) return;
    const providers = makeVoiceProviders(this.env, id);
    this.transcriber = providers.transcriber;
    this.tts = providers.tts;
    this.voiceMode = providers.mode;
    this.providerVertical = id;
  }

  async queueJobs(jobs = [], context = {}) {
    if (!this.env.SIDE_EFFECTS) return [];
    const tenant = context.tenant || await this.tenantFor();
    const verticalId = context.verticalId || this.state.verticalId;
    const tierId = context.tierId || this.state.tierId;
    const results = [];
    for (const job of jobs) {
      const payload = job.payload ? {
        tenantId: tenant.id || "default",
        tenant_id: tenant.id || "default",
        toNumber: tenant.toNumber || this.state.toNumber || null,
        to_number: tenant.toNumber || this.state.toNumber || null,
        verticalId,
        tierId,
        ...job.payload,
      } : job.payload;
      try {
        await this.env.SIDE_EFFECTS.send({ ...job, payload });
        results.push({ ...job, mode: "queued" });
      } catch (error) {
        log(this.env, "queue_send_failed", { reason: String(error?.message || error) });
        results.push({ ...job, ok: false, mode: "error" });
      }
    }
    return results;
  }

  async beforeCallStart(connection) {
    const tenant = await this.tenantFor();
    const tierId = tenant.tierId || this.state.tierId || (this.env.DEFAULT_TIER === "starter" ? "starter" : "pro");
    if (!hasFeature(tierId, "voice_247")) {
      log(this.env, "voice_call_rejected", { reason: "feature_not_in_tier", tier: tierId });
      return false;
    }
    if (!this.transcriber || !this.tts) {
      log(this.env, "voice_call_rejected", { reason: "provider_not_configured" });
      return false;
    }
    // Workers AI TTS emits MP3; Twilio/Telnyx transports require PCM/mulaw.
    if (this.voiceMode === "workers-ai-mp3" && this.env.ALLOW_WORKERS_AI_TELEPHONY !== "true") {
      log(this.env, "voice_call_rejected", { reason: "telephony_requires_pcm_tts", mode: this.voiceMode });
      return false;
    }
    return specialtyHooks.beforeCallStart(connection, { specialty: specialtyHooks, tenant, tierId });
  }

  async onCallStart(connection) {
    const tenant = await this.tenantFor();
    const verticalId = tenant.verticalId || this.env.DEFAULT_VERTICAL || this.state.verticalId;
    await this.ensureProviders(verticalId);
    const tierId = tenant.tierId || this.state.tierId || (this.env.DEFAULT_TIER === "starter" ? "starter" : "pro");
    const compliance = complianceForTenant(tenant);
    const start = specialtyHooks.onCallStart({ channel: "voice", now: new Date(), tenant, compliance, tierId, verticalId });
    const baseGreeting = tenant.greetingOverride || resolveVertical(verticalId).greeting;
    const composed = composeGreeting(baseGreeting, compliance, "voice");
    const announced = [composed, start?.addendum].filter(Boolean).join(" ");
    this.setState({
      ...this.state,
      tenantId: tenant.id || "default",
      toNumber: tenant.toNumber || agentIdentity(this.ctx),
      verticalId,
      tierId,
      sessionId: `phone-${connection?.id || agentIdentity(this.ctx)}`,
      announcedGreeting: announced,
      recordingConsent: "pending",
      history: [],
      events: [],
      lastSummary: null,
      ...(start?.statePatch || {}),
    });
    if (announced) await this.speak(connection, announced);
    if (start?.events?.length) {
      await this.queueJobs(start.events.map((event) => ({ kind: "event", payload: event })), { tenant, verticalId, tierId });
    }
    log(this.env, "voice_call_start", {
      connectionId: connection?.id || null,
      tenant: tenant.id || "default",
      to: tenant.toNumber || agentIdentity(this.ctx),
      disclosure: compliance.aiDisclosureRequired,
      consent: compliance.recordingConsentModel,
      spokenGreeting: Boolean(announced),
      specialty: specialtyHooks.status({ now: new Date() }).id,
    });
    return start;
  }

  async onInterrupt(connection) {
    const interrupted = specialtyHooks.onInterrupt({ connection, lane: this.state.lane, priority: this.state.priority });
    if (interrupted?.statePatch) this.setState({ ...this.state, ...interrupted.statePatch });
    if (interrupted?.events?.length) {
      this.setState({ ...this.state, events: [...this.state.events, ...interrupted.events].slice(-DEFAULT_HISTORY_LIMIT) });
      await this.queueJobs(interrupted.events.map((event) => ({ kind: "event", payload: event })));
    }
    return interrupted;
  }

  async onTurn(transcript, context = {}) {
    const started = Date.now();
    const tenant = await this.tenantFor();
    const compliance = complianceForTenant(tenant);
    const verticalId = tenant.verticalId || this.state.verticalId || this.env.DEFAULT_VERTICAL || "dental";
    await this.ensureProviders(verticalId);
    const tierId = tenant.tierId || this.state.tierId || (this.env.DEFAULT_TIER === "starter" ? "starter" : "pro");
    const cleanTranscript = specialtyHooks.afterTranscribe(transcript, context.connection);
    if (!cleanTranscript) return "";
    const consent = applyRecordingConsent(this.state, cleanTranscript, compliance);
    const greeting = this.state.announcedGreeting || "";
    const sessionId = this.state.sessionId || `phone-${context.connection?.id || agentIdentity(this.ctx)}`;
    const specialized = specialtyHooks.decide(cleanTranscript, {
      message: cleanTranscript, channel: "voice", greeting, compliance, tenant, tierId, verticalId,
      now: new Date(), lane: this.state.lane, priority: this.state.priority, sessionId,
    });
    const result = specialized || answer({
      message: cleanTranscript, verticalId, tierId, sessionId, channel: "voice", tenant, compliance,
    });
    const phrased = await phraseWithModel(this.env, result, verticalId, { tenant, compliance, tierId });
    const spoken = specialtyHooks.beforeSynthesize(phrased, context.connection) || "";

    const jobs = consentFilteredJobs(result.jobs || [], consent.allowRecording);
    const hasEscalation = jobs.some((job) => (job.kind || job.type) === "escalation");
    if (!hasEscalation && (result.priority === "urgent" || result.events.some((event) => event.type === "escalation"))) {
      jobs.push({
        kind: "escalation",
        payload: {
          tenantId: tenant.id || "default", toNumber: tenant.toNumber || null, sessionId,
          verticalId, reason: result.intent || "urgent_voice_call",
          webhookUrl: tenant.escalationWebhookUrl || null,
          message: cleanTranscript.slice(0, 500),
        },
      });
    }

    const callerText = consent.allowRecording ? transcript : "[withheld pending recording consent]";
    this.setState({
      ...this.state,
      tenantId: tenant.id || "default",
      toNumber: tenant.toNumber || this.state.toNumber,
      verticalId,
      tierId,
      recordingConsent: consent.status,
      history: [...this.state.history, { role: "caller", text: callerText }, { role: "agent", text: spoken }].slice(-DEFAULT_HISTORY_LIMIT),
      events: [...this.state.events, ...consent.events, ...result.events].slice(-DEFAULT_HISTORY_LIMIT),
      lane: result.ruleId || this.state.lane || "fallback",
      priority: result.priority || this.state.priority || "normal",
    });

    const eventJobs = result.events.map((event) => ({ kind: "event", payload: event }));
    await this.queueJobs([...eventJobs, ...jobs], { tenant, verticalId, tierId });

    log(this.env, "voice_turn", {
      intent: result.intent,
      events: result.events.map((event) => event.type),
      consent: consent.status,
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
    const enrichedSummary = { ...summary, specialty: ended.addendum, recordingConsent: this.state.recordingConsent || "pending" };
    const endEvents = [
      ...(ended.events || []),
      { type: "call_summary", channel: "voice", label: "Call summary created", detail: `${summary.reason}: ${summary.outcome}` },
    ];
    this.setState({
      ...this.state,
      ...(ended.statePatch || {}),
      lastSummary: enrichedSummary,
      events: [...this.state.events, ...endEvents].slice(-DEFAULT_HISTORY_LIMIT),
    });
    const recordingConsent = applyRecordingConsent(this.state, "", compliance);
    const jobs = consentFilteredJobs([
      ...(ended.jobs || []),
      ...(enrichedSummary.sentTo?.includes("crm")
        ? [{ kind: "crm", payload: { object: "call_summary", ...enrichedSummary, tenantId: tenant.id || "default" } }]
        : []),
      ...(enrichedSummary.sentTo?.includes("email")
        ? [{ kind: "email", payload: { template: "call_summary", ...enrichedSummary, tenantId: tenant.id || "default" } }]
        : []),
    ], recordingConsent.allowRecording);
    if (this.state.priority === "urgent" && !jobs.some((job) => (job.kind || job.type) === "escalation")) {
      jobs.push({ kind: "escalation", payload: { tenantId: tenant.id || "default", toNumber: tenant.toNumber || null, reason: "urgent_call_end", webhookUrl: tenant.escalationWebhookUrl || null } });
    }
    await this.queueJobs(endEvents.map((event) => ({ kind: "event", payload: event })), { tenant });
    await this.queueJobs(jobs, { tenant });
    log(this.env, "voice_call_end", {
      summaryId: summary.id, tenant: tenant.id || "default", connectionId: connection?.id || null,
      consent: this.state.recordingConsent || "pending",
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
    log(this.env, "voice_after_synthesize", {
      connectionId: connection?.id || null,
      characters: String(text || "").length,
      hasAudio: Boolean(audio),
    });
    return audio;
  }

  onStateChanged(state, source) {
    const result = specialtyHooks.onStateChanged(state, source);
    if (result?.log) log(this.env, "agent_state_changed", result.log);
  }
}
