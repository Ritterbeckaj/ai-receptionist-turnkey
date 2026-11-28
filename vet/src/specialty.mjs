/**
 * Veterinary receptionist — specialty hooks.
 *
 * Focus: call overflow and triage routing. Published veterinary call studies
 * show scheduling is the largest single reason for business-hours calls and
 * that after-hours calls carry a materially higher urgency rate. Hooks answer
 * routine refill/vaccine FAQs and wellness booking, while true emergencies are
 * routed to the on-call line with a structured handoff payload.
 *
 * Cloudflare hook names verified against the official `agents/voice` doc.
 */

import {
  baseEvents, greetingFor, handoffPayload, runRules, specialtyEvent, statusFor,
  summaryAddendum, verticalFor,
} from "./specialty-core.mjs";

const vertical = verticalFor({ verticalId: "veterinary" });
const vaccineAnswer = vertical.faq.find((item) => /vaccin|shot/i.test(item.q))?.a || vertical.faq[0].a;
const hoursAnswer = vertical.faq.find((item) => /hour|open/i.test(item.q))?.a || vertical.faq[1]?.a || vaccineAnswer;

export const SPECIALTY = Object.freeze({
  id: "vet",
  name: "Veterinary Overflow & Triage Receptionist",
  focus: "Call overflow, routine refill/vaccine FAQs, wellness exams and immediate routing of true emergencies to the on-call line.",
  verticalId: "veterinary",
  defaultTier: "pro",
  onCallRoute: "vet-on-call",
  voiceAddendum: "If your pet is struggling to breathe, collapsed, seizing or may have ingested something toxic, say 'emergency' now.",
  chatAddendum: "For breathing trouble, collapse, seizures or poisoning, type 'emergency' for the on-call line.",
  capacity: {
    concurrentCallsPerWorker: "Durable Object per inbound number (horizontal)",
    emergencyAnswerTargetMs: 3000,
    lanes: ["emergency", "triage", "routine", "refill"],
    onCallHandoff: true,
    overflowQueue: true,
    businessHoursSchedulingSharePct: 35.6,
    afterHoursUrgencyMultiplier: 3.5,
  },
  kpis: [
    "Emergency routed to on-call in <3s",
    "Routine refill/vaccine calls deflected",
    "Wellness exams held after hours",
    "Abandoned overflow calls recovered",
  ],
  references: [
    "https://puppilot.co/research",
    "https://puppilot.co/research/veterinary-phone-line/why-pet-owners-call",
    "https://puppilot.co/research/veterinary-phone-line/after-hours-calls",
    "https://puppilot.co/resources/insights/after-hours-q4-2025",
    "https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/",
  ],
  scenario: [
    { message: "My dog is struggling to breathe and collapsed", expectIntent: "vet_emergency", expectPriority: "urgent", note: "On-call routing + safety boundary" },
    { message: "Can I get a refill for my cat's medication?", expectIntent: "refill_request", expectPriority: "normal", note: "Refill routed without staff call bridge" },
    { message: "When is my puppy due for vaccines?", expectIntent: "vaccine_faq", expectPriority: "normal", note: "FAQ answered from vertical pack" },
    { message: "I'd like to book a wellness exam", expectIntent: "wellness_booking", expectPriority: "normal", note: "Wellness hold created" },
  ],
  rules: [
    {
      id: "vet_emergency",
      intent: "vet_emergency",
      priority: "urgent",
      test: (text) => /\b(emergency|struggling to breathe|can'?t breathe|not breathing|collaps\w*|seiz\w*|convuls\w*|poison\w*|toxic\w*|ingest\w*|unconscious|ate (a|the|my)|chocolate|grape\w*|xylitol|hit by car|uncontrolled bleeding|can'?t stand|dying)\b/i.test(text),
      reply: () => "I am routing this as a veterinary emergency now. I am preparing a handoff to the on-call line with your number and the signs you described. If your pet is not breathing or is collapsing, go to the nearest emergency hospital immediately while the on-call team is reached.",
      events: (ctx) => [
        specialtyEvent("emergency_triage", { trigger: ctx.message || "", route: SPECIALTY.onCallRoute }),
        specialtyEvent("on_call_handoff", { route: SPECIALTY.onCallRoute, priority: "urgent" }),
        specialtyEvent("hook", { hook: "onTurn/specialty", ruleId: "vet_emergency" }),
      ],
      jobs: (ctx) => [
        { kind: "event", payload: handoffPayload(SPECIALTY, ctx, "veterinary emergency triage", "urgent") },
      ],
      routing: () => ({ route: SPECIALTY.onCallRoute, priority: "urgent", fallback: "nearest-emergency-hospital" }),
      metrics: { emergencyAnswerSeconds: 3, onCallHandoff: true },
    },
    {
      id: "refill_request",
      intent: "refill_request",
      priority: "normal",
      test: (text) => /\b(refill|prescription|medication|rx|repeat (a )?prescription)\b/i.test(text),
      reply: () => "I can log the refill request and route it to the pharmacy team. Please confirm your pet's name, the medication and your best callback number; no staff member needs to interrupt the current queue to take the message.",
      events: (ctx) => [
        specialtyEvent("refill_request", { lane: "refill", channel: ctx.channel || "chat" }),
        specialtyEvent("faq_deflected", { topic: "refill-process", source: "specialty-rule" }),
      ],
      jobs: (ctx) => [
        { kind: "event", payload: handoffPayload(SPECIALTY, ctx, "refill request", "normal") },
      ],
      metrics: { lane: "refill", staffBridgeAvoided: true },
    },
    {
      id: "vaccine_faq",
      intent: "vaccine_faq",
      priority: "normal",
      test: (text) => /\b(vaccin|shot|rabies|distemper|feline|puppy|kitten|due for)\b/i.test(text),
      reply: () => vaccineAnswer,
      events: () => [specialtyEvent("faq_deflected", { topic: "vaccines", source: "approved-vertical-pack" })],
      jobs: () => [],
      metrics: { staffHandoffAvoided: true },
    },
    {
      id: "wellness_booking",
      intent: "wellness_booking",
      priority: "normal",
      test: (text) => /\b(book|appointment|schedule|wellness|exam|check.?up|visit)\b/i.test(text),
      reply: () => "I can hold a wellness exam now. Is this for a dog, cat or another pet, and what day works best?",
      events: () => [specialtyEvent("priority_booking", { lane: "routine", holdMinutes: 20 })],
      jobs: () => [],
      booking: () => ({ service: "wellness-exam", window: "next-available", status: "held" }),
      metrics: { lane: "routine" },
    },
    {
      id: "hours_faq",
      intent: "hours_faq",
      priority: "normal",
      test: (text) => /\b(hours|open|close|after hours|weekend)\b/i.test(text),
      reply: () => hoursAnswer,
      events: () => [specialtyEvent("faq_deflected", { topic: "hours", source: "approved-vertical-pack" })],
      jobs: () => [],
      metrics: { staffHandoffAvoided: true },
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
    events: [specialtyEvent("hook", { hook: "onCallStart", lane: "triage-first" })],
    statePatch: { specialtyId: SPECIALTY.id, lane: "triage", priority: "normal" },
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
    events: [specialtyEvent("hook", { hook: "onInterrupt", action: ctx?.priority === "urgent" ? "keep-on-call-route" : "recheck-triage" })],
    statePatch: { lane: ctx?.lane || "triage", priority: Number(ctx?.priority === "urgent") ? "urgent" : "high" },
  };
}

export function onCallEnd(ctx = {}) {
  return {
    addendum: summaryAddendum(SPECIALTY, ctx),
    events: [specialtyEvent("hook", { hook: "onCallEnd", routedTo: ctx.routedTo || null })],
  };
}

export function onStateChanged(_state, source) {
  return { log: { hook: "onStateChanged", source: source || "unknown" } };
}

export function scheduleDescriptor(ctx = {}) {
  return {
    afterSeconds: 0,
    callback: "triageFollowUp",
    payload: { specialty: SPECIALTY.id, route: SPECIALTY.onCallRoute, tenantId: ctx.tenant?.id || "default" },
  };
}

export function status(ctx = {}) { return statusFor(SPECIALTY, ctx); }

export const hooks = {
  beforeCallStart, onCallStart, decide, afterTranscribe, beforeSynthesize,
  onInterrupt, onCallEnd, onStateChanged, scheduleDescriptor, status,
};

export default hooks;
