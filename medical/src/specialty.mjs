/**
 * Medical practice receptionist — specialty hooks.
 *
 * Focus: reduce front-desk burnout and hold-out times by finishing routine
 * work first: hours, directions, insurance acceptance FAQs and basic
 * appointment requests. Verified sources caution against invented national
 * hold-time averages and point to VA/Medicare targets, while MGMA/NIOSH data
 * document staffing strain. Hooks therefore deflect FAQs fully, capture only
 * structured appointment requests, and escalate clinical/urgent items.
 *
 * Cloudflare hook names verified against the official `agents/voice` doc.
 */

import {
  baseEvents, greetingFor, handoffPayload, runRules, specialtyEvent, statusFor,
  summaryAddendum, verticalFor,
} from "./specialty-core.mjs";

const vertical = verticalFor({ verticalId: "wellness" });
const insuranceAnswer = vertical.faq.find((item) => /insurance/i.test(item.q))?.a || "Please bring your insurance card; coverage is verified before treatment.";
const hoursAnswer = vertical.faq.find((item) => /hour|open/i.test(item.q))?.a || vertical.hours;

export const SPECIALTY = Object.freeze({
  id: "medical",
  name: "Medical Front-Desk Deflection Receptionist",
  focus: "Cut hold-out times and front-desk burnout by resolving hours, directions, insurance FAQs and basic appointment requests without a staff bridge.",
  verticalId: "wellness",
  defaultTier: "pro",
  onCallRoute: "medical-nurse-line",
  voiceAddendum: "I can answer hours, directions and insurance questions, or take an appointment request, without putting you on hold.",
  chatAddendum: "Ask me about hours, directions, accepted insurance or a basic appointment request.",
  capacity: {
    concurrentCallsPerWorker: "Durable Object per inbound number (horizontal)",
    firstAnswerTargetMs: 2500,
    lanes: ["faq", "appointment", "insurance", "clinical-escalation"],
    concurrentCallers: "one agent instance per caller; no queue wait for routine work",
    vaAnswerTargetSeconds: 30,
    medicareAdvantageHoldTargetMinutes: 2,
    staffBridgeForRoutine: false,
  },
  kpis: [
    "Routine FAQ resolved with zero staff transfer",
    "Average speed of answer for routine requests",
    "Appointment requests captured without hold",
    "Repeat calls avoided per 100 calls",
  ],
  references: [
    "https://www.mgma.com/mgma-stats/how-s-it-going-at-your-medical-practice-s-front-desk-",
    "https://medphone.ai/blog/medical-office-hold-times/",
    "https://www.healthtalkai.com/healthcare-front-desk-burnout-the-hidden-cost-practices-cant-afford-to-ignore/",
    "https://info.pmimd.com/blog/the-front-desk-first-impression-tips-for-improving-the-patient-experience",
    "https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/",
  ],
  scenario: [
    { message: "What are your hours tomorrow?", expectIntent: "medical_hours", expectPriority: "normal", note: "Hours FAQ deflected" },
    { message: "How do I get to your office from the highway?", expectIntent: "directions_faq", expectPriority: "normal", note: "Directions answered from tenant facts" },
    { message: "Do you accept my PPO plan?", expectIntent: "medical_insurance", expectPriority: "normal", note: "Insurance FAQ deflected" },
    { message: "I'd like to request an appointment next week", expectIntent: "appointment_request", expectPriority: "high", note: "Basic request captured, no hold" },
    { message: "I have chest pain and cannot breathe", expectIntent: "clinical_escalation", expectPriority: "urgent", note: "Safety boundary + nurse line handoff" },
  ],
  rules: [
    {
      id: "clinical_escalation",
      intent: "clinical_escalation",
      priority: "urgent",
      test: (text) => /\b(chest pain|can'?t breathe|cannot breathe|difficulty breathing|stroke|faint\w*|unconscious|severe bleeding|suicidal|overdos\w*|anaphylaxis|emergency)\b/i.test(text),
      reply: () => "I am not able to give clinical advice. Because of the symptoms you described, call emergency services now. I am also preparing a nurse-line handoff with your number and the exact words you used.",
      events: (ctx) => [
        specialtyEvent("staff_handoff", { route: SPECIALTY.onCallRoute, priority: "urgent" }),
        specialtyEvent("hook", { hook: "onTurn/specialty", ruleId: "clinical_escalation" }),
      ],
      jobs: (ctx) => [
        { kind: "event", payload: handoffPayload(SPECIALTY, ctx, "clinical symptom escalation", "urgent") },
      ],
      routing: () => ({ route: SPECIALTY.onCallRoute, priority: "urgent", fallback: "emergency-services" }),
      metrics: { emergencyBoundary: true, staffBridge: true },
    },
    {
      id: "medical_hours",
      intent: "medical_hours",
      priority: "normal",
      test: (text) => !/\b(book|booking|appointment|schedule|visit|new patient|next week)\b/i.test(text) && /\b(hours|open|close|tomorrow|weekend|holiday|what time|when are you)\b/i.test(text),
      reply: (ctx) => `${hoursAnswer} For a same-day appointment request, I can take that next without a hold.`,
      events: () => [specialtyEvent("faq_deflected", { topic: "hours", source: "tenant-or-vertical-pack" })],
      jobs: () => [],
      metrics: { staffHandoffAvoided: true },
    },
    {
      id: "directions_faq",
      intent: "directions_faq",
      priority: "normal",
      test: (text) => /\b(directions|where are you|address|from the highway|parking|how do i get|map|location)\b/i.test(text),
      reply: (ctx) => `${ctx.tenant?.address || ctx.tenant?.businessName || vertical.businessName} — ${vertical.city}. Parking and entrance details are on the confirmation text; I can send the address now if you share your phone number.`,
      events: () => [specialtyEvent("faq_deflected", { topic: "directions", source: "tenant-or-vertical-pack" })],
      jobs: () => [],
      metrics: { staffHandoffAvoided: true },
    },
    {
      id: "medical_insurance",
      intent: "medical_insurance",
      priority: "normal",
      test: (text) => /\b(insurance|ppo|hmo|copay|coverage|accept|deductible|medicare|medicaid)\b/i.test(text),
      reply: () => insuranceAnswer,
      events: (ctx) => [
        specialtyEvent("faq_deflected", { topic: "insurance", source: "approved-vertical-pack" }),
        specialtyEvent("insurance_verification", { mode: "staff-back-office", reason: ctx.message || "" }),
      ],
      jobs: (ctx) => [
        { kind: "event", payload: handoffPayload(SPECIALTY, ctx, "insurance verification queue", "normal") },
      ],
      metrics: { staffHandoffAvoided: true },
    },
    {
      id: "appointment_request",
      intent: "appointment_request",
      priority: "high",
      test: (text) => /\b(book|appointment|schedule|request|visit|new patient|next week|tomorrow)\b/i.test(text),
      reply: () => "I can take a basic appointment request now. What day and time do you prefer, and what type of visit is it? I will capture it for the scheduling team without putting you in the queue.",
      events: (ctx) => [
        specialtyEvent("appointment_request", { lane: "appointment", hold: true, channel: ctx.channel || "chat" }),
        specialtyEvent("hook", { hook: "onTurn/specialty", ruleId: "appointment_request" }),
      ],
      jobs: (ctx) => [
        { kind: "event", payload: handoffPayload(SPECIALTY, ctx, "basic appointment request", "normal") },
      ],
      booking: () => ({ service: "general-visit", window: "requested", status: "held", priority: "high" }),
      lead: () => ({ kind: "appointment_request" }),
      metrics: { lane: "appointment", queueWaitSeconds: 0 },
    },
  ],
});

export function decide(message, ctx = {}) {
  const rule = runRules(SPECIALTY.rules, message, { ...ctx, specialty: SPECIALTY });
  if (!rule) return null;
  const greeting = ctx.channel === "voice"
    ? String(ctx.greeting || "")
    : greetingFor(SPECIALTY, ctx.greeting || "", ctx.compliance || {}, ctx.channel || "chat");
  return {
    ...rule,
    specialty: SPECIALTY.id,
    text: [greeting, rule.replyText].filter(Boolean).join(" "),
    greeting: ctx.greeting || "",
    tenant: ctx.tenant || null,
    compliance: ctx.compliance || null,
    events: baseEvents(ctx.compliance || {}, rule.events),
  };
}

export function beforeCallStart(_connection, _ctx) { return true; }

export function onCallStart(ctx = {}) {
  return {
    addendum: SPECIALTY.voiceAddendum,
    events: [specialtyEvent("hook", { hook: "onCallStart", lane: "faq-first" })],
    statePatch: { specialtyId: SPECIALTY.id, lane: "faq", priority: "normal", queueWaitSeconds: 0 },
    log: { hook: "onCallStart", specialty: SPECIALTY.id },
  };
}

export function afterTranscribe(transcript) {
  return String(transcript || "").trim().replace(/\s+/g, " ");
}

export function beforeSynthesize(text) {
  return String(text || "").trim();
}

export function onInterrupt(ctx = {}) {
  return {
    events: [specialtyEvent("hook", { hook: "onInterrupt", action: "preserve-request-without-hold" })],
    statePatch: { lane: ctx?.lane || "faq", priority: Number(ctx?.priority === "urgent") ? "urgent" : "high" },
  };
}

export function onCallEnd(ctx = {}) {
  return {
    addendum: summaryAddendum(SPECIALTY, ctx),
    events: [specialtyEvent("hook", { hook: "onCallEnd", faqDeflected: ctx.faqDeflected || 0 })],
  };
}

export function onStateChanged(_state, source) {
  return { log: { hook: "onStateChanged", source: source || "unknown" } };
}

export function scheduleDescriptor(ctx = {}) {
  return {
    afterSeconds: 0,
    callback: "appointmentRequestFollowUp",
    payload: { specialty: SPECIALTY.id, lane: "appointment", tenantId: ctx.tenant?.id || "default" },
  };
}

export function status(ctx = {}) { return statusFor(SPECIALTY, ctx); }

export const hooks = {
  beforeCallStart, onCallStart, decide, afterTranscribe, beforeSynthesize,
  onInterrupt, onCallEnd, onStateChanged, scheduleDescriptor, status,
};

export default hooks;
