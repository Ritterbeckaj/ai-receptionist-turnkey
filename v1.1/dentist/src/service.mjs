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
import {
  deliverEmail, emailProviderStatus, htmlToText, isEmailOptOut,
  normalizeEmailAddress, renderEmail, stripQuotedReply,
} from "./email.mjs";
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
    detail: typeof event.detail === "string" || event.detail == null ? event.detail : JSON.stringify(event.detail),
    tenant_id: context.tenant?.id || null,
    to_number: context.toNumber || null,
    vertical: context.verticalId,
    tier: context.tierId,
    session_id: context.sessionId,
  });
}

/** Flatten a queue payload into template fields without dropping the originals. */
function emailTemplateData(payload = {}, vertical = {}) {
  const fields = payload.fields || {};
  const name = [fields.firstname, fields.lastname].filter(Boolean).join(" ")
    || fields.name || payload.name || "";
  return {
    ...fields,
    ...payload,
    name,
    service: payload.service || fields.service || "",
    day: payload.requestedDay || payload.day || "",
    time: payload.requestedTime || payload.time || "",
    when: payload.when
      || [payload.requestedDay || payload.day, payload.requestedTime || payload.time].filter(Boolean).join(" at ")
      || "the next available slot",
    timezone: payload.timezone || vertical.timezone || "",
    caller: payload.caller || name,
    reason: payload.reason || payload.intent || "",
    outcome: payload.outcome || "",
    actionItems: Array.isArray(payload.actionItems)
      ? payload.actionItems.map((item) => `- ${item}`).join("\n")
      : String(payload.actionItems || ""),
    compliance: payload.compliance || vertical.compliance || "",
  };
}

export function createService(env = {}, options = {}) {
  const store = options.store || createStore(env);
  const phrase = options.phrase || identity;
  const enqueue = options.enqueue;
  const tenantResolver = options.tenantResolver || createTenantResolver(env);
  const decide = options.decide || null;
  const specialtyHooks = options.specialtyHooks || null;
  const providers = () => ({ ...providerStatus(env), email: emailProviderStatus(env) });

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
    if (kind === "email") {
      const payload = job.payload || {};
      const vertical = resolveVertical(payload.verticalId || env.DEFAULT_VERTICAL || "dental");
      const recipient = normalizeEmailAddress(job.to || payload.to || payload.fields?.email || payload.email);
      if (recipient && await store.isEmailOptedOut(recipient)) {
        return { ...job, ok: true, mode: "opt_out_suppressed", suppressed: true };
      }
      if (payload.template) {
        if (!recipient) return { ...job, ...(await sendLeadEmail(env, payload)) };
        const tenantRef = payload.tenantId || payload.fields?.tenant_id || payload.fields?.tenantId;
        const tenant = tenantRef ? await tenantResolver.resolveById(tenantRef) : null;
        const rendered = renderEmail({
          template: payload.template,
          data: emailTemplateData(payload, vertical),
          vertical,
          specialty: specialtyHooks,
          businessName: tenant?.businessName || null,
        });
        return { ...job, ...(await deliverEmail(env, { to: recipient, from: env.EMAIL_FROM, ...rendered })) };
      }
      return { ...job, ...(await sendLeadEmail(env, payload)) };
    }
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
      if (crmAllowed) jobs.push({ kind: "crm", payload });
      const emailTemplate = result.intent === "emergency"
        ? "emergency_handoff"
        : result.booking ? "booking_confirmation" : "new_lead";
      const when = result.booking
        ? (result.booking.requestedDay
          ? `${result.booking.requestedDay} at ${result.booking.requestedTime || "the next open time"}`
          : "the next available slot")
        : "";
      if (context.channel !== "email" && result.lead?.email) {
        jobs.push({
          kind: "email",
          payload: {
            ...payload,
            template: emailTemplate,
            sessionId: context.sessionId,
            when,
            ...(result.booking ? {
              service: result.booking.service,
              requestedDay: result.booking.requestedDay,
              requestedTime: result.booking.requestedTime,
              timezone: result.booking.timezone,
            } : {}),
          },
        });
      } else if (context.channel !== "email" && env.EMAIL_WEBHOOK_URL) {
        jobs.push({ kind: "email", payload: { ...payload, sessionId: context.sessionId } });
      }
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
    if (result.intent === "emergency" || result.priority === "urgent" || result.events.some((event) => event.type === "escalation")) {
      if (!jobs.some((job) => (job.kind || job.type) === "escalation")) {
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
            route: result.routing?.route || null,
            message: String(input.message || input.text || "").slice(0, 500),
          },
        });
      }
    }
    const smsRecipient = input.phone || input.from;
    if (result.intent === "opt_out" && smsRecipient) {
      const stored = await store.addOptOut(smsRecipient, context.channel || "chat");
      if (!stored.ok) {
        saved.push(await store.add(eventRecord({
          type: "opt_out", channel: "sms", label: "Opt-out write failed", detail: stored.reason || "unknown",
        }, context)));
      }
    }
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
      providers: providers(),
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
    return { ...result, events: saved, context, jobs: await runJobs(jobs, context.sideEffectsAllowed), providers: providers() };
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
    return { summary, events: saved, context, jobs: await runJobs(jobs, context.sideEffectsAllowed), providers: providers() };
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
    return { ...result, events: saved, context, jobs: await runJobs([], context.sideEffectsAllowed), providers: providers() };
  }

  /**
   * Inbound email turn: opt-out handling, the normal chat pipeline and a
   * threaded reply to the sender. The caller decides whether the reply is
   * actually delivered (deliver:false keeps it for tests and admin previews).
   */
  async function emailInbound(input = {}) {
    const from = normalizeEmailAddress(input.from);
    const to = normalizeEmailAddress(input.to);
    const subject = String(input.subject || "").slice(0, 300);
    const message = stripQuotedReply(String(input.text || "") || htmlToText(input.html || "")).slice(0, 8000);
    const tenant = input.tenant || await tenantResolver.resolveByEmail(to);
    const context = await contextFor({
      tenantId: tenant.id,
      toNumber: input.toNumber,
      tierId: input.tierId,
      sessionId: input.sessionId,
      sideEffectsAllowed: input.sideEffectsAllowed,
      channel: "email",
      now: input.now,
    });
    const vertical = resolveVertical(context.verticalId);
    const businessName = tenant.businessName || vertical.businessName;
    const replyAllowed = input.deliver !== false && input.sideEffectsAllowed !== false;

    if (from && await store.isEmailOptedOut(from)) {
      return { replied: false, reason: "opted_out", context };
    }

    // Bounces, vacation replies and no-reply senders must never get an answer (mail loops).
    if (input.autoSubmitted || /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster)@/i.test(from)) {
      return { replied: false, reason: "auto_submitted", context };
    }

    if (isEmailOptOut(subject) || isEmailOptOut(message)) {
      const optOut = await store.addEmailOptOut(from, "email-reply");
      const saved = await store.add(eventRecord({
        type: "opt_out", channel: "email", label: "Email opt-out honored", detail: from,
      }, context));
      if (!optOut.ok) {
        // Never tell someone they unsubscribed when the record was not stored.
        return { replied: false, reason: "opt_out_write_failed", optOut, events: [saved], context };
      }
      const confirmation = !replyAllowed
        ? { ok: true, mode: "suppressed" }
        : await deliverEmail(env, {
          to: from, from: env.EMAIL_FROM,
          ...renderEmail({ template: "opt_out_confirmation", data: { business: businessName }, vertical, specialty: specialtyHooks }),
        });
      return { replied: Boolean(confirmation.ok) && confirmation.mode !== "suppressed", optOut, events: [saved], delivery: confirmation, context };
    }

    const result = await chat({
      message: message || "(empty email)",
      channel: "email",
      email: from,
      sessionId: input.sessionId || `email-${from || "unknown"}`,
      tenant,
      toNumber: context.toNumber,
      tierId: input.tierId,
      sideEffectsAllowed: input.sideEffectsAllowed,
    });
    const reply = renderEmail({
      template: "inbound_reply",
      data: { subject, replyText: result.text, business: businessName },
      vertical,
      specialty: specialtyHooks,
    });
    const delivery = !replyAllowed
      ? { ok: true, mode: "suppressed" }
      : await deliverEmail(env, {
        to: from, from: env.EMAIL_FROM, replyTo: to, ...reply,
        headers: input.messageId ? { "In-Reply-To": input.messageId, References: input.messageId } : {},
      });
    return { replied: Boolean(delivery.ok), result, reply, delivery, context };
  }

  return {
    store,
    tenantResolver,
    chat,
    missedCall,
    callSummary,
    routing,
    emailInbound,
    events: (limit = 200) => store.list(limit),
    clear: () => store.clear(),
    dispatch,
    runJobs,
  };
}
