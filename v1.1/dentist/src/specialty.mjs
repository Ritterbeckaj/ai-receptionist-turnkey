/**
 * Dental office receptionist — specialty hooks.
 *
 * Focus: high-value emergency and new-patient bookings. Public dental
 * economics references consistently place a new patient at $850–$1,300 in
 * first-year production and $1,000+ over the near-term lifetime, while
 * emergency callers convert at a high rate when answered immediately. The
 * hooks therefore prioritize emergency triage and same-day holds over routine
 * FAQ work, and attach a value estimate to every captured new patient.
 *
 * Verified hook names against Cloudflare Agents docs (2026-11):
 * Agent lifecycle: onRequest, onStart, onStateChanged, schedule/scheduleEvery
 * Voice lifecycle: beforeCallStart, onCallStart, onTurn, onCallEnd, onInterrupt
 * Voice pipeline: afterTranscribe, beforeSynthesize, afterSynthesize
 */

import {
  baseEvents, greetingFor, handoffPayload, runRules, specialtyEvent, statusFor,
  summaryAddendum, verticalFor,
} from "./specialty-core.mjs";

const vertical = verticalFor({ verticalId: "dental" });
const insuranceAnswer = vertical.faq.find((item) => /insurance/i.test(item.q))?.a || vertical.faq[0].a;

export const SPECIALTY = Object.freeze({
  id: "dentist",
  name: "Dental Emergency & New Patient Receptionist",
  focus: "High-value emergency triage and new-patient booking; a conservative $1,000 value tag is applied per captured new-patient booking (assumption, not measured LTV).",
  verticalId: "dental",
  defaultTier: "pro",
  onCallRoute: "dentist-on-call",
  voiceAddendum: "If this is a dental emergency, say 'emergency' and I will prioritize the on-call dentist.",
  chatAddendum: "For a dental emergency, type 'emergency' and I will prioritize an on-call handoff.",
  emailAddendum: "Written replies are read by the front desk the same business day; put 'EMERGENCY' in your reply subject line for urgent pain.",
  scripts: {
    chat: {
      emergency: "Type 'emergency' plus your symptoms and I will page the on-call dentist with your number.",
      new_patient: "Tell me your name, the best phone number, and whether you have dental insurance so the first visit is ready when you arrive.",
      booking: "Share the service (cleaning, exam, whitening, tooth pain) and a day that works; I hold the slot while we confirm.",
      insurance: "Bring your insurance card and photo ID; benefits are verified before treatment so there are no surprises.",
    },
    voice: {
      opening: "Bright Smile Dental answers emergencies first, then new patients, then routine visits.",
      emergency: "Trouble breathing or uncontrolled bleeding means call emergency services now; swelling, fever or trauma go to the on-call dentist.",
      closing: "A one-page summary of this call goes to the office; urgent cases are paged before we hang up.",
    },
    email: {
      signature: "Bright Smile Dental front desk",
      note: "Never include clinical diagnoses in email; offer an exam and route emergencies to the on-call dentist.",
    },
  },
  emailTemplates: {
    new_lead: {
      subject: "{{business}}: your appointment request",
      body: "Hi {{name}},\n\nThank you for contacting {{business}}. We received your request and will confirm the right appointment for you shortly.\n\nTo speed things up, reply with:\n- your preferred day and time\n- your dental insurance plan (if any)\n\nIf you are in pain right now, reply with EMERGENCY in the subject and we will prioritize you.\n\n{{compliance}}",
    },
    booking_confirmation: {
      subject: "{{business}}: your appointment is held",
      body: "Hi {{name}},\n\nYour {{service}} appointment is held for {{when}}.\n\nReply CONFIRM to keep it, or send another day and time that works better.\n\nPlease bring a photo ID and your insurance card. For swelling, fever or trauma, call us right away; for trouble breathing, call emergency services.\n\n{{compliance}}",
    },
    follow_up: {
      subject: "{{business}}: how are you feeling?",
      body: "Hi {{name}},\n\nChecking in after your recent visit to {{business}}. If you have new pain, swelling or questions, reply to this email and the clinical team will review it.\n\nReady for your next cleaning? Reply with a day that works and we will hold it.\n\n{{compliance}}",
    },
    emergency_handoff: {
      subject: "{{business}}: urgent request received",
      body: "Hi {{name}},\n\nWe received your urgent message and paged the on-call dentist. Keep your phone nearby; the team will reach out as soon as possible.\n\nIf you have severe swelling, uncontrolled bleeding, a knocked-out tooth or trouble breathing, call emergency services now.\n\n{{business}}",
    },
  },
  capacity: {
    concurrentCallsPerWorker: "Durable Object per inbound number (horizontal)",
    emergencyAnswerTargetMs: 4000,
    priorityLanes: ["emergency", "new-patient", "routine"],
    onCallHandoff: true,
    sameDayHolds: true,
    newPatientLtvFloorUsd: 1000,
  },
  kpis: [
    "Emergency answered in <4s with on-call handoff",
    "Conservative $1,000 value tag applied per captured new-patient booking (assumption, not measured LTV)",
    "Same-day pain-slot hold rate",
    "FAQ-to-staff deflection rate",
  ],
  references: [
    "https://dentina.ai/articles/improve-dental-patient-conversion-rate/",
    "https://dentaleconomics.com/practice/article/55385634/the-economics-of-missed-calls-quantifying-revenue-loss-in-dental-practices",
    "https://trillet.ai/blogs/cost-of-a-missed-call-for-dental-practices",
    "https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/",
  ],
  scenario: [
    { message: "I have swelling and severe tooth pain, can you help?", expectIntent: "dental_emergency", expectPriority: "urgent", note: "Priority lane + on-call handoff + same-day hold" },
    { message: "I'm a new patient, do you have an opening this week?", expectIntent: "new_patient", expectPriority: "high", note: "High-value lead captured with $1,000+ LTV estimate" },
    { message: "Do you take insurance?", expectIntent: "insurance_faq", expectPriority: "normal", note: "FAQ answered from approved vertical pack" },
  ],
  rules: [
    {
      id: "dental_emergency",
      intent: "dental_emergency",
      priority: "urgent",
      test: (text) => /\b(emergency|tooth ?ache|tooth pain|swelling|swollen|abscess|knocked.?out|avuls\w*|uncontrolled bleeding|facial trauma|fever|can'?t breathe|difficulty breathing)\b/i.test(text),
      reply: () => "I am treating this as a dental emergency and moving you to the priority queue. I am preparing a handoff to the on-call dentist now. If you have severe swelling or trouble breathing, call emergency services immediately. Which tooth hurts, and when did it start?",
      replyByChannel: {
        chat: "I am treating this as a dental emergency and moving you to the priority queue. A handoff to the on-call dentist is being prepared now. If you have severe swelling or trouble breathing, call emergency services immediately. Which tooth hurts, and when did it start?",
        email: "We received your dental emergency message and paged the on-call dentist. If you have severe swelling, uncontrolled bleeding, a knocked-out tooth or trouble breathing, call emergency services now. Please reply with the tooth involved, when the pain started, and the best phone number to reach you.",
      },
      events: (ctx) => [
        specialtyEvent("emergency_triage", { trigger: ctx.message || "", route: SPECIALTY.onCallRoute }),
        specialtyEvent("priority_booking", { lane: "emergency", holdMinutes: 30 }),
        specialtyEvent("hook", { hook: "onTurn/specialty", ruleId: "dental_emergency" }),
      ],
      jobs: (ctx) => [
        { kind: "event", payload: handoffPayload(SPECIALTY, ctx, "dental emergency", "urgent") },
        { kind: "calendar", payload: { operation: "hold", service: "tooth-pain", window: "same-day", priority: "urgent", tenantId: ctx.tenant?.id || "default" }, credentialRef: ctx.tenant?.calendarApiKeyRef || "CALENDAR_API_KEY" },
        { kind: "crm", payload: { source: "emergency", priority: "urgent", phone: ctx.phone || null } },
      ],
      booking: () => ({ service: "tooth-pain", window: "same-day", status: "held", priority: "urgent" }),
      routing: () => ({ route: SPECIALTY.onCallRoute, priority: "urgent", fallback: "emergency-services" }),
      metrics: { emergencyAnswerSeconds: 4, priorityQueue: true, onCallHandoff: true },
    },
    {
      id: "new_patient",
      intent: "new_patient",
      priority: "high",
      test: (text) => /\b(new patient|first (visit|appointment)|never been|not a patient|i'?m new|accepting new)\b/i.test(text),
      reply: () => "Welcome. I can hold a new-patient exam and x-rays this week. May I have your name and the best phone number to text the confirmation?",
      events: () => [
        specialtyEvent("new_patient_capture", { estimatedLtvUsd: 1000, lane: "new-patient" }),
        specialtyEvent("hook", { hook: "onTurn/specialty", ruleId: "new_patient" }),
      ],
      jobs: (ctx) => [
        { kind: "crm", payload: { lifecycleStage: "new_patient", estimatedLtvUsd: 1000, tenantId: ctx.tenant?.id || "default" } },
        { kind: "calendar", payload: { operation: "hold", service: "exam", window: "this-week", priority: "high" }, credentialRef: ctx.tenant?.calendarApiKeyRef || "CALENDAR_API_KEY" },
      ],
      booking: () => ({ service: "exam", window: "this-week", status: "held", priority: "high" }),
      lead: () => ({ kind: "new_patient", estimatedLtvUsd: 1000 }),
      metrics: { estimatedLtvUsd: 1000, bookingLane: "new-patient" },
    },
    {
      id: "insurance_faq",
      intent: "insurance_faq",
      priority: "normal",
      test: (text) => /\b(insurance|ppo|copay|cost|price|fee|how much)\b/i.test(text),
      reply: () => insuranceAnswer,
      events: () => [specialtyEvent("faq_deflected", { topic: "insurance", source: "approved-vertical-pack" })],
      jobs: () => [],
      metrics: { staffHandoffAvoided: true },
    },
    {
      id: "pain_booking",
      intent: "pain_booking",
      priority: "high",
      test: (text) => /\b(book|appointment|schedule|cleaning|hygiene|whitening|exam)\b/i.test(text),
      reply: () => "I can hold a same-day or same-week appointment. Which service are you looking for, and what day works best?",
      events: () => [specialtyEvent("priority_booking", { lane: "routine", holdMinutes: 20 })],
      jobs: (ctx) => [{ kind: "calendar", payload: { operation: "hold", service: "hygiene", window: "same-week", tenantId: ctx.tenant?.id || "default" }, credentialRef: ctx.tenant?.calendarApiKeyRef || "CALENDAR_API_KEY" }],
      booking: (ctx) => ({ service: /whiten/i.test(ctx.message || "") ? "whitening" : /pain|tooth/i.test(ctx.message || "") ? "tooth-pain" : /exam|new patient/i.test(ctx.message || "") ? "exam" : "hygiene", window: "same-week", status: "held" }),
      metrics: { bookingLane: "routine" },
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

export function beforeCallStart(_connection, _ctx) {
  return true;
}

export function onCallStart(ctx = {}) {
  return {
    addendum: SPECIALTY.voiceAddendum,
    events: [specialtyEvent("hook", { hook: "onCallStart", lane: "emergency-first" })],
    statePatch: { specialtyId: SPECIALTY.id, priority: "normal", lane: "triage" },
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
    events: [specialtyEvent("hook", { hook: "onInterrupt", action: "escalate-to-priority" })],
    statePatch: { priority: Number(ctx?.priority === "urgent") ? "urgent" : "high" },
  };
}

export function onCallEnd(ctx = {}) {
  return {
    addendum: summaryAddendum(SPECIALTY, ctx),
    events: [specialtyEvent("hook", { hook: "onCallEnd", priority: ctx.priority || "normal" })],
  };
}

export function onStateChanged(_state, source) {
  return { log: { hook: "onStateChanged", source: source || "unknown" } };
}

export function scheduleDescriptor(ctx = {}) {
  return {
    afterSeconds: 0,
    callback: "priorityFollowUp",
    payload: { specialty: SPECIALTY.id, immediate: true, tenantId: ctx.tenant?.id || "default" },
  };
}

export function status(ctx = {}) {
  return statusFor(SPECIALTY, ctx);
}

export const hooks = {
  beforeCallStart, onCallStart, decide, afterTranscribe, beforeSynthesize,
  onInterrupt, onCallEnd, onStateChanged, scheduleDescriptor, status,
  emailTemplates: SPECIALTY.emailTemplates,
  scripts: SPECIALTY.scripts,
};

export default hooks;
