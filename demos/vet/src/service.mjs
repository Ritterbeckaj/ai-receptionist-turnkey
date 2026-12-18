/**
 * Provider-neutral application service.
 *
 * The Worker, the Node demo server and the test suite all call this layer so
 * there is one implementation of the product workflow and one place where
 * side effects are declared. Tenant configuration is resolved from D1 by the
 * inbound To number (or by tenantId for chat widgets) before any answer.
 */

import {
  answer,
  crmSyncPayload,
  handleMissedCall,
  composeFollowUp,
  createCallSummary,
} from "./receptionist.mjs";
import { deliverEscalation, deliverSms, providerStatus, sendLeadEmail, syncCalendar, syncCrm } from "./integrations.mjs";
import { createStore, normalizeEventRecord } from "./store.mjs";
import { createTenantResolver, calendarCredentialStatus } from "./tenants.mjs";
import { complianceForTenant, composeGreeting } from "./compliance.mjs";
import { resolveVertical } from "./verticals.mjs";
import { featureGate } from "./tiers.mjs";
import { routeInquiry } from "./routing.mjs";

const identity = (result) => Promise.resolve(result.text);

function shortId() {
  return globalThis.crypto?.randomUUID?.()?.slice(0, 8) || Math.random().toString(36).slice(2, 10);
}

function eventRecord(event, context) {
  return normalizeEventRecord({
    id: `evt-${context.sessionId || "session"}-${event.type}-${shortId()}`,
    ...event,
    tenant_id: context.tenant?.id || null,
    to_number: context.toNumber || null,
    vertical: context.verticalId,
    tier: context.tierId,
    session_id: context.sessionId,
  });
}

export function createService(env = {}, options = {}) {
  const store = options.store || createStore(env);
  const phrase = options.phrase || identity;
  const enqueue = options.enqueue;
  const tenantResolver = options.tenantResolver || createTenantResolver(env);
  const decide = options.decide || null;
  const specialtyHooks = options.specialtyHooks || null;

  async function resolveTenant(input = {}) {
    if (input.tenant) return input.tenant;
    const toNumber = input.toNumber || input.to || input.Called || input.To;
    if (toNumber) return tenantResolver.resolveByToNumber(toNumber);
    if (input.tenantId || input.tenantSlug) return tenantResolver.resolveById(input.tenantId || input.tenantSlug);
    return tenantResolver.resolveByToNumber(env.DEFAULT_TO_NUMBER || "");
  }

  async function contextFor(input = {}, fallbackTier = "starter") {
    const tenant = await resolveTenant(input);
    const compliance = tenant.compliance || complianceForTenant(tenant);
    const toNumber = input.toNumber || input.to || input.Called || input.To || tenant.toNumber || null;
    const now = input.now ? new Date(input.now) : new Date();
    return {
      verticalId: input.verticalId || tenant.verticalId || env.DEFAULT_VERTICAL || "dental",
      tierId: input.tierId || tenant.tierId || env.DEFAULT_TIER || fallbackTier,
      sessionId: input.sessionId || `session-${toNumber || "default"}-${shortId()}`,
      tenant,
      compliance,
      toNumber,
      channel: input.channel || "chat",
      now,
      calendar: calendarCredentialStatus(tenant, env),
      sideEffectsAllowed: input.sideEffectsAllowed !== false,
    };
  }

  function greetingForContext(context) {
    const vertical = resolveVertical(context.verticalId);
    return composeGreeting(context.tenant?.greetingOverride || vertical.greeting, context.compliance, context.channel);
  }

  async function decideFor(input, context) {
    if (!decide) return null;
    return decide(String(input.message || input.text || ""), {
      ...context,
      message: String(input.message || input.text || ""),
      phone: input.phone || input.from || null,
      greeting: greetingForContext(context),
      specialty: specialtyHooks,
    });
  }

  async function persist(events, context) {
    const saved = [];
    for (const event of events) saved.push(await store.add(eventRecord(event, context)));
    return saved;
  }

  async function dispatch(job) {
    const kind = job.kind || job.type;
    if (kind === "sms") {
      if (job.to && await store.isOptedOut(job.to)) {
        return { ...job, ok: true, mode: "opt_out_suppressed", suppressed: true };
      }
      return { ...job, ...(await deliverSms(env, { to: job.to, body: job.body })) };
    }

    if (kind === "crm") return { ...job, ...(await syncCrm(env, job.payload)) };
    if (kind === "email") return { ...job, ...(await sendLeadEmail(env, job.payload)) };
    if (kind === "calendar") return { ...job, ...(await syncCalendar(env, job.payload, job.credentialRef)) };
    if (kind === "event") return { ...job, ...(await store.add(job.payload)) };
    if (kind === "escalation") return { ...job, ...(await deliverEscalation(env, job.payload)) };
    return { ...job, ok: false, mode: "error", reason: "unknown_job_kind" };
  }

  async function runJobs(jobs, allowed = true) {
    const results = [];
    for (const job of jobs) {
      if (!allowed) {
        results.push({ ...job, ok: false, mode: "blocked", reason: "side_effects_require_authorization" });
        continue;
      }
      if (enqueue) {
        await enqueue(job);
        results.push({ ...job, mode: "queued" });
      } else if (env.SIDE_EFFECTS) {
        await env.SIDE_EFFECTS.send(job);
        results.push({ ...job, mode: "queued" });
      } else {
        results.push(await dispatch(job));
      }
    }
    return results;
  }

  async function chat(input = {}) {
    const context = await contextFor(input);
    const specialized = await decideFor(input, context);
    const result = specialized || answer({
      ...input,
      verticalId: context.verticalId,
      tierId: context.tierId,
      sessionId: context.sessionId,
      channel: context.channel,
      tenant: context.tenant,
      compliance: context.compliance,
    });
    const text = await phrase(result, context.verticalId, context);
    const saved = await persist(result.events, context);
    const hasContactLead = Boolean(result.lead?.email || result.lead?.phone || result.lead?.name);
    const crmAllowed = featureGate(context.tierId, "crm_sync").allowed;
    const jobs = specialized
      ? (result.jobs || []).filter((job) => {
          if (job.kind === "calendar" || job.kind === "email") return false;
          if (job.kind === "crm") return !hasContactLead && crmAllowed;
          return true;
        })
      : [];

    if (result.lead?.email || result.lead?.phone || result.lead?.name) {
      const payload = crmSyncPayload({
        verticalId: context.verticalId,
        lead: result.lead,
        intent: result.intent,
        tenantId: context.tenant?.id || null,
      });
      jobs.push({ kind: "crm", payload });
      jobs.push({ kind: "email", payload: { ...payload, template: "new_lead", sessionId: context.sessionId } });
    }
    if (result.booking) {
      jobs.push({
        kind: "calendar",
        credentialRef: context.calendar.ref,
        payload: {
          ...result.booking,
          tenantId: context.tenant?.id || null,
          verticalId: context.verticalId,
          tierId: context.tierId,
          calendarProvider: context.calendar.provider,
        },
      });
    }
    if (result.intent === "emergency" || result.events.some((event) => event.type === "escalation")) {
      jobs.push({
        kind: "escalation",
        payload: {
          tenantId: context.tenant?.id || null,
          toNumber: context.toNumber || null,
          sessionId: context.sessionId,
          verticalId: context.verticalId,
          reason: result.intent,
          escalation: resolveVertical(context.verticalId).escalation,
          webhookUrl: context.tenant?.escalationWebhookUrl || null,
          message: String(input.message || input.text || "").slice(0, 500),
        },
      });
    }
    const smsRecipient = input.phone || input.from;
    const smsEvent = result.events.find((event) => event.type === "sms");
    if (smsEvent && smsRecipient) {
      if (await store.isOptedOut(smsRecipient)) {
        saved.push(await store.add(eventRecord({
          type: "opt_out", channel: "sms", label: "SMS suppressed by opt-out",
          detail: String(smsRecipient),
        }, context)));
      } else {
        jobs.push({ kind: "sms", to: smsRecipient, body: smsEvent.detail });
      }
    }

    return {
      ...result,
      text,
      context,
      events: saved,
      jobs: await runJobs(jobs, context.sideEffectsAllowed),
      providers: providerStatus(env),
      specialty: specialized ? { id: specialized.specialty, ruleId: specialized.ruleId, priority: specialized.priority, routing: specialized.routing } : null,
    };
  }

  async function missedCall(input = {}) {
    const context = await contextFor(input);
    const smsRecipient = input.phone || input.from;
    const optedOut = smsRecipient ? await store.isOptedOut(smsRecipient) : false;
    const result = handleMissedCall({
      ...input,
      optedOut,
      verticalId: context.verticalId,
      tierId: context.tierId,
      sessionId: context.sessionId,
      tenant: context.tenant,
      compliance: context.compliance,
    });
    const saved = await persist(result.events, context);
    const jobs = [];
    if (result.sent && (input.phone || input.from)) {
      const to = input.phone || input.from;
      jobs.push({ kind: "sms", to, body: result.body });
      if (featureGate(context.tierId, "sms_followups").allowed) {
        jobs.push({
          kind: "sms",
          to,
          body: composeFollowUp({ verticalId: context.verticalId, kind: "post_call" }).body,
        });
      }
    }
    return { ...result, events: saved, context, jobs: await runJobs(jobs, context.sideEffectsAllowed), providers: providerStatus(env) };
  }

  async function callSummary(input = {}) {
    const context = await contextFor(input, "pro");
    const summary = createCallSummary({
      ...input,
      verticalId: context.verticalId,
      tierId: context.tierId,
      sessionId: context.sessionId,
      tenant: context.tenant,
      compliance: context.compliance,
    });
    const saved = await persist([{
      type: "call_summary",
      channel: "voice",
      label: "Call summary created",
      detail: `${summary.reason}: ${summary.outcome}`,
    }], context);
    const jobs = [];
    if (summary.sentTo.includes("crm")) {
      jobs.push({ kind: "crm", payload: { object: "call_summary", tenantId: context.tenant?.id || null, fields: summary } });
    }
    if (summary.sentTo.includes("email")) {
      jobs.push({ kind: "email", payload: { template: "call_summary", tenantId: context.tenant?.id || null, fields: summary } });
    }
    return { summary, events: saved, context, jobs: await runJobs(jobs, context.sideEffectsAllowed), providers: providerStatus(env) };
  }

  async function routing(input = {}) {
    const context = await contextFor(input);
    const result = routeInquiry({ ...input, ...context });
    const saved = await persist([{
      type: result.allowed ? "routing" : "feature_gate",
      channel: "system",
      label: result.allowed ? "Inquiry routed" : "Routing not in tier",
      detail: result.message,
    }], context);
    return { ...result, events: saved, context, jobs: await runJobs([], context.sideEffectsAllowed), providers: providerStatus(env) };
  }

  return {
    store,
    tenantResolver,
    chat,
    missedCall,
    callSummary,
    routing,
    events: (limit = 200) => store.list(limit),
    clear: () => store.clear(),
    dispatch,
    runJobs,
  };
}
