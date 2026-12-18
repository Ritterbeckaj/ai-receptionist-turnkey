/**
 * Shared, provider-neutral hook helpers for the five specialty receptionists.
 *
 * Cloudflare Agents docs (verified 2026-11-27) define these hook surfaces:
 *   Agent lifecycle: onRequest, onStart, onStateChanged, schedule/scheduleEvery
 *   Voice lifecycle: beforeCallStart, onCallStart, onCallEnd, onInterrupt
 *   Voice pipeline:  afterTranscribe, beforeSynthesize, afterSynthesize
 *   Required turn:   onTurn(transcript, context)
 * This module holds the deterministic logic those hooks call. It has no
 * cloudflare: imports so the same behavior is unit-testable under plain Node.
 */
import { complianceEvents } from "./compliance.mjs";
import { resolveVertical } from "./verticals.mjs";
import { featureGate } from "./tiers.mjs";

const LABELS = {
  emergency_triage: "Emergency triage started",
  priority_booking: "Priority booking hold created",
  new_patient_capture: "New patient captured",
  new_patient_intake: "New patient intake started",
  reschedule_request: "Recurring appointment reschedule request",
  recall_candidate: "Recall candidate identified",
  recall_scheduled: "Recall follow-up scheduled",
  refill_request: "Refill request logged",
  on_call_handoff: "On-call handoff prepared",
  after_hours_booking: "After-hours / weekend booking held",
  impulse_booking: "Impulse booking window detected",
  faq_deflected: "FAQ answered without staff handoff",
  appointment_request: "Basic appointment request captured",
  insurance_verification: "Insurance verification queued for staff",
  staff_handoff: "Staff handoff prepared",
  opt_out: "SMS opt-out honored",
  compliance: "Disclosure and consent policy applied",
  recording_consent: "Recording consent state",
  hook: "Specialty hook executed",
  feature_gate: "Capability not included in tier",
};

export function specialtyEvent(type, detail = {}, channel = "voice") {
  return {
    type,
    channel,
    label: LABELS[type] || type,
    detail,
    at: new Date().toISOString(),
  };
}

export function verticalFor(specialty) {
  return resolveVertical(specialty.verticalId);
}

/**
 * Execute the first matching rule. Rules are ordered by specificity: an
 * emergency/urgent rule must precede a general booking or FAQ rule.
 */
export function runRules(rules, message, ctx = {}) {
  const text = String(message || "");
  for (const rule of rules) {
    const match = rule.test(text, ctx);
    if (!match) continue;
    const positive = match === true ? {} : match;
    const events = typeof rule.events === "function" ? rule.events(ctx, positive) : (rule.events || []);
    const jobs = typeof rule.jobs === "function" ? rule.jobs(ctx, positive) : (rule.jobs || []);
    const booking = typeof rule.booking === "function" ? rule.booking(ctx, positive) : (rule.booking || null);
    const routing = typeof rule.routing === "function" ? rule.routing(ctx, positive) : (rule.routing || null);
    const lead = typeof rule.lead === "function" ? rule.lead(ctx, positive) : (rule.lead || null);
    const value = {
      handled: true,
      intent: rule.intent,
      priority: rule.priority || "normal",
      replyText: typeof rule.reply === "function" ? rule.reply(ctx, positive) : String(rule.reply || ""),
      events: events.map((event) => (event.type ? event : specialtyEvent(event))),
      jobs,
      booking,
      routing,
      lead,
      metrics: { ...(ctx.specialty?.capacity || {}), ...(rule.metrics || {}) },
      ruleId: rule.id,
    };
    return applyTierGate(value, ctx);
  }
  return null;
}

/** Preserve the turnkey tier gates even when a specialty rule matched. */
export function applyTierGate(result, ctx = {}) {
  if (!result.booking) return result;
  const gate = featureGate(ctx.tierId || "starter", "live_booking");
  if (gate.allowed) return result;
  return {
    ...result,
    booking: null,
    replyText: `${gate.message} I have still captured the request for staff review.`,
    events: [
      ...result.events,
      specialtyEvent("feature_gate", { feature: "live_booking", tier: ctx.tierId || "starter" }, ctx.channel || "chat"),
    ],
    jobs: (result.jobs || []).filter((job) => job.kind !== "calendar" && job.kind !== "email"),
  };
}

/** Base greeting is already compliance-composed by the caller; append niche only. */
export function greetingFor(specialty, greeting = "", compliance = {}, channel = "voice") {
  const base = String(greeting || "");
  const addendum = channel === "voice" ? (specialty.voiceAddendum || "") : (specialty.chatAddendum || "");
  return [base, addendum].filter(Boolean).join(" ");
}

/** Always include compliance events; specialty hooks add their own events. */
export function baseEvents(compliance, specialtyEvents = []) {
  return [...complianceEvents(compliance || {}, "pending"), ...specialtyEvents];
}

/** Deterministic handoff payload for on-call staff and escalation webhooks. */
export function handoffPayload(specialty, ctx = {}, reason = "", priority = "urgent") {
  return {
    specialty: specialty.id,
    reason,
    priority,
    tenantId: ctx.tenant?.id || "default",
    toNumber: ctx.tenant?.toNumber || ctx.toNumber || null,
    channel: ctx.channel || "voice",
    sessionId: ctx.sessionId || null,
    route: specialty.onCallRoute || `${specialty.id}-on-call`,
    summary: ctx.summary || null,
    timestamp: new Date().toISOString(),
  };
}

/** Compact capacity summary used by /api/specialty and the live demo. */
export function statusFor(specialty, ctx = {}) {
  return {
    id: specialty.id,
    name: specialty.name,
    focus: specialty.focus,
    vertical: specialty.verticalId,
    defaultTier: specialty.defaultTier,
    onCallRoute: specialty.onCallRoute || `${specialty.id}-on-call`,
    capacity: specialty.capacity,
    kpis: specialty.kpis,
    rules: (specialty.rules || []).map((rule) => ({ id: rule.id, intent: rule.intent, priority: rule.priority || "normal" })),
    scenarios: specialty.scenario || [],
    references: specialty.references,
    hooks: [
      "onRequest", "onStateChanged",
      "beforeCallStart", "onCallStart", "onTurn", "onCallEnd", "onInterrupt",
      "afterTranscribe", "beforeSynthesize", "afterSynthesize",
    ],
    now: ctx.now instanceof Date ? ctx.now.toISOString() : null,
  };
}

/** Called from onCallEnd(): niche-specific summary fields. */
export function summaryAddendum(specialty, ctx = {}) {
  return {
    specialty: specialty.id,
    priority: ctx.priority || "normal",
    routedTo: ctx.routedTo || null,
    bookingId: ctx.bookingId || null,
    heldSlots: ctx.heldSlots || 0,
    faqDeflected: ctx.faqDeflected || 0,
    estimatedValue: ctx.estimatedValue || null,
    complianceModel: ctx.compliance?.recordingConsentModel || "all_party",
  };
}

/** After-hours / weekend detection for booking-urgency niches. */
export function timeWindow(date = new Date(), config = {}) {
  const day = date.getDay();
  const hour = date.getHours() + date.getMinutes() / 60;
  const weekend = day === 0 || day === 6;
  const afterHours = hour >= (config.afterHour ?? 20) || hour < (config.beforeHour ?? 9);
  return {
    weekend,
    afterHours,
    impulseWindow: weekend || afterHours,
    label: weekend ? "weekend" : afterHours ? "after-hours" : "business-hours",
    iso: date.toISOString(),
  };
}
