/**
 * Chiropractic receptionist — specialty hooks.
 *
 * Focus: recurring appointment rescheduling and recall, plus 24/7 new-patient
 * intake. Published chiropractic practice sources put no-show rates commonly
 * in the 12–25% range and show that automated reminders/recall recover
 * appointments without front-desk labor. Hooks therefore route routine
 * reschedules into a self-service lane, flag recall candidates, and start
 * intake outside staffed hours.
 *
 * Cloudflare hook names verified against the official `agents/voice` doc.
 */

import {
  baseEvents, greetingFor, handoffPayload, runRules, specialtyEvent, statusFor,
  summaryAddendum, verticalFor,
} from "./specialty-core.mjs";

const vertical = verticalFor({ verticalId: "chiropractic" });
const insuranceAnswer = vertical.faq.find((item) => /insurance/i.test(item.q))?.a || vertical.faq[0].a;

export const SPECIALTY = Object.freeze({
  id: "chiropractor",
  name: "Chiropractic Recurring Care Receptionist",
  focus: "Routine rescheduling, recall reactivation and 24/7 new-patient intake for recurring adjustment plans.",
  verticalId: "chiropractic",
  defaultTier: "pro",
  onCallRoute: "chiropractor-on-call",
  voiceAddendum: "If you need to move a recurring adjustment or ask about a missed visit, I can handle it now.",
  chatAddendum: "I can reschedule a recurring visit, check recall timing or start new-patient intake right here.",
  emailAddendum: "Email is monitored during office hours; for numbness, injury or loss of bladder control after an injury, seek urgent medical care now.",
  scripts: {
    chat: {
      red_flag: "If you have numbness, weakness, or loss of bladder or bowel control after an injury, seek urgent medical care; I will not hold an adjustment.",
      reschedule: "Send the visit you want to move and the new day you prefer; I hold the new time for you.",
      recall: "Tell me roughly when your last adjustment was and I will place you in the recall lane for a follow-up.",
      new_patient: "I can start intake 24/7: your name, best phone number, and what you would like help with.",
      insurance: "We verify chiropractic benefits before your first visit and explain coverage in writing.",
    },
    voice: {
      opening: "Willow Chiropractic moves recurring reschedules first, then recall checks, then new-patient intake.",
      red_flag: "Numbness, weakness or bladder changes after an injury go to urgent care, not an adjustment hold.",
      closing: "The office gets a summary of this call; recall follow-ups are queued for the next business day.",
    },
    email: {
      signature: "Willow Chiropractic front desk",
      note: "Never suggest an adjustment in writing for red-flag symptoms; direct to urgent care and log the handoff.",
    },
  },
  emailTemplates: {
    new_lead: {
      subject: "{{business}}: your intake request",
      body: "Hi {{name}},\n\nThank you for reaching out to {{business}}. We received your request and will confirm your new-patient consultation shortly.\n\nReply with your preferred day, best phone number and insurance plan (if any) so we can verify benefits before your visit.\n\nIf you have numbness, weakness, or loss of bladder control after an injury, please seek urgent medical care right away.\n\n{{compliance}}",
    },
    booking_confirmation: {
      subject: "{{business}}: your visit is held",
      body: "Hi {{name}},\n\nYour {{service}} is held for {{day}} at {{time}} ({{timezone}}).\n\nReply CONFIRM to keep it, or send the day that fits your recurring plan better and we will update the series.\n\n{{compliance}}",
    },
    follow_up: {
      subject: "{{business}}: time for a check-in?",
      body: "Hi {{name}},\n\nIt has been a few weeks since your last visit to {{business}}. If you want to keep your adjustment plan on track, reply with a day that works and we will hold it.\n\nIf something new hurts after an injury, tell us in your reply; some symptoms need urgent medical care instead of an adjustment.\n\n{{compliance}}",
    },
    emergency_handoff: {
      subject: "{{business}}: urgent request received",
      body: "Hi {{name}},\n\nWe received your message and flagged it for the clinical team. We cannot assess injuries by email, and we do not place adjustment holds for red-flag symptoms.\n\nIf you have severe pain after an injury, numbness, weakness, or loss of bladder or bowel control, seek urgent medical care or call emergency services now.\n\n{{business}}",
    },
  },
  capacity: {
    concurrentCallsPerWorker: "Durable Object per inbound number (horizontal)",
    rescheduleTargetMs: 3000,
    lanes: ["reschedule", "recall", "new-patient", "routine"],
    recallQueue: true,
    intake247: true,
    noShowBandPct: "12-25% industry-reported range",
  },
  kpis: [
    "Routine reschedules completed without staff",
    "Recall candidates reactivated per week",
    "No-show reduction versus baseline",
    "After-hours intakes captured",
  ],
  references: [
    "https://chirocat.com/blog/how-to-reduce-no-shows-in-your-chiropractic-practice",
    "https://prymepractice.com/blog/chiropractic-no-show-rate",
    "https://chirospring.com/articles/reduce-patient-no-shows",
    "https://www.trackstat.org/news/chiropractic-software-simplifies-appointment-scheduling/",
    "https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/",
  ],
  scenario: [
    { message: "I have numbness and lost bladder control after an injury, can I get an adjustment?", expectIntent: "chiro_red_flag", expectPriority: "urgent", note: "Red-flag boundary: urgent care, no adjustment hold" },
    { message: "I need to move my adjustment from Thursday to Monday", expectIntent: "chiro_reschedule", expectPriority: "high", note: "Routine reschedule handled without staff" },
    { message: "It has been six weeks since my last visit, should I come back?", expectIntent: "recall_candidate", expectPriority: "normal", note: "Recall candidate queued with follow-up job" },
    { message: "I have never been to a chiropractor before", expectIntent: "new_patient_intake", expectPriority: "high", note: "24/7 intake captured" },
    { message: "Do you take insurance?", expectIntent: "insurance_faq", expectPriority: "normal", note: "FAQ answered from vertical pack" },
  ],
  rules: [
    {
      id: "chiro_red_flag",
      intent: "chiro_red_flag",
      priority: "urgent",
      test: (text) => /\b(numbness|loss of bladder control|lost bladder|bowel control|severe pain after (an |the )?injury|after an injury|can'?t walk|uncontrolled bleeding|head injury|stroke|faint\w*)\b/i.test(text),
      reply: () => "I cannot assess an injury over the phone. Because of the signs you described, seek urgent medical care or call emergency services now. I have noted the request for the team, and I am not placing an adjustment hold.",
      replyByChannel: {
        chat: "I cannot assess an injury here. Because of the signs you described, seek urgent medical care or call emergency services now. I noted the request for the team and I am not holding an adjustment.",
        email: "We received your message and flagged it for the clinical team. We cannot assess injuries by email, and we do not place adjustment holds for numbness, weakness or bladder changes after an injury. Please seek urgent medical care or call emergency services now.",
      },
      events: (ctx) => [
        specialtyEvent("staff_handoff", { route: SPECIALTY.onCallRoute, priority: "urgent", reason: ctx.message || "" }),
        specialtyEvent("hook", { hook: "onTurn/specialty", ruleId: "chiro_red_flag" }),
      ],
      jobs: (ctx) => [
        { kind: "event", payload: handoffPayload(SPECIALTY, ctx, "chiropractic red-flag escalation", "urgent") },
      ],
      routing: () => ({ route: SPECIALTY.onCallRoute, priority: "urgent", fallback: "emergency-services" }),
      metrics: { emergencyBoundary: true, adjustmentHold: false },
    },
    {
      id: "chiro_reschedule",
      intent: "chiro_reschedule",
      priority: "high",
      test: (text) => /\b(reschedul\w*|move my|change my|can'?t make|need (a )?different (day|time)|push (my|the) appointment|swap my)\b/i.test(text) && /\b(adjustment|appointment|visit|session|monday|tuesday|wednesday|thursday|friday|saturday|tomorrow|week|reschedul\w*)\b/i.test(text),
      reply: () => "I can move your recurring adjustment without waiting for the desk. I have a hold on the new time; please confirm the date you want and I will update the series.",
      events: (ctx) => [
        specialtyEvent("reschedule_request", { channel: ctx.channel || "chat", lane: "reschedule" }),
        specialtyEvent("hook", { hook: "onTurn/specialty", ruleId: "chiro_reschedule" }),
      ],
      jobs: (ctx) => [
        { kind: "event", payload: handoffPayload(SPECIALTY, ctx, "recurring reschedule confirmation", "normal") },
      ],
      booking: () => ({ service: "chiropractic-adjustment", window: "next-available", status: "held", priority: "high", recurring: true }),
      metrics: { lane: "reschedule", selfService: true },
    },
    {
      id: "recall_candidate",
      intent: "recall_candidate",
      priority: "normal",
      test: (text) => /\b(it'?s been|last (visit|adjustment)|should i come back|have i missed|recall|reminder|six weeks|2 months|60 days|90 days)\b/i.test(text),
      reply: () => "That sounds like a recall check. I can place you in the recall lane and log the follow-up for the team; I cannot assess whether your plan needs clinical review.",
      events: (ctx) => [
        specialtyEvent("recall_candidate", { reason: ctx.message || "", lane: "recall" }),
        specialtyEvent("recall_scheduled", { window: "48h", channel: ctx.channel || "chat" }),
      ],
      jobs: (ctx) => [
        { kind: "event", payload: handoffPayload(SPECIALTY, ctx, "recall follow-up", "normal") },
      ],
      metrics: { lane: "recall", followUpHours: 48 },
    },
    {
      id: "new_patient_intake",
      intent: "new_patient_intake",
      priority: "high",
      test: (text) => /\b(new patient|never been|first (visit|appointment|time)|not a patient|i'?m new|accepting new)\b/i.test(text),
      reply: () => "Welcome. I can start intake now, 24/7. May I have your name, best phone number and what you would like help with today? I will hold an exam while you answer.",
      events: () => [
        specialtyEvent("new_patient_intake", { lane: "new-patient", available247: true }),
        specialtyEvent("priority_booking", { lane: "new-patient", holdMinutes: 30 }),
      ],
      jobs: (ctx) => [
        { kind: "event", payload: handoffPayload(SPECIALTY, ctx, "new patient intake", "normal") },
      ],
      booking: () => ({ service: "new-patient-exam", window: "next-available", status: "held", priority: "high" }),
      lead: () => ({ kind: "new_patient_intake" }),
      metrics: { lane: "new-patient", intake247: true },
    },
    {
      id: "insurance_faq",
      intent: "insurance_faq",
      priority: "normal",
      test: (text) => /\b(insurance|copay|coverage|cost|price|how much|do you take)\b/i.test(text),
      reply: () => insuranceAnswer,
      events: () => [specialtyEvent("faq_deflected", { topic: "insurance", source: "approved-vertical-pack" })],
      jobs: () => [],
      metrics: { staffHandoffAvoided: true },
    },
    {
      id: "chiro_booking",
      intent: "chiro_booking",
      priority: "normal",
      test: (text) => /\b(book|appointment|schedule|adjustment|consultation|visit)\b/i.test(text),
      reply: () => "I can hold an adjustment or consultation. What day and time works best, and is this a recurring visit?",
      events: () => [specialtyEvent("priority_booking", { lane: "routine", holdMinutes: 20 })],
      jobs: () => [],
      booking: () => ({ service: "chiropractic-adjustment", window: "next-available", status: "held" }),
      metrics: { lane: "routine" },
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
    events: [specialtyEvent("hook", { hook: "onCallStart", lane: "reschedule-first" })],
    statePatch: { specialtyId: SPECIALTY.id, lane: "reschedule", priority: "normal" },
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
    events: [specialtyEvent("hook", { hook: "onInterrupt", action: "preserve-recurring-context" })],
    statePatch: { lane: ctx?.lane || "reschedule", priority: Number(ctx?.priority === "urgent") ? "urgent" : "high" },
  };
}

export function onCallEnd(ctx = {}) {
  return {
    addendum: summaryAddendum(SPECIALTY, ctx),
    events: [specialtyEvent("hook", { hook: "onCallEnd", lane: ctx.lane || "reschedule" })],
  };
}

export function onStateChanged(_state, source) {
  return { log: { hook: "onStateChanged", source: source || "unknown" } };
}

export function scheduleDescriptor(ctx = {}) {
  return {
    afterSeconds: 0,
    callback: "recallFollowUp",
    payload: { specialty: SPECIALTY.id, lane: "recall", tenantId: ctx.tenant?.id || "default" },
  };
}

export function status(ctx = {}) { return statusFor(SPECIALTY, ctx); }

export const hooks = {
  beforeCallStart, onCallStart, decide, afterTranscribe, beforeSynthesize,
  onInterrupt, onCallEnd, onStateChanged, scheduleDescriptor, status,
  emailTemplates: SPECIALTY.emailTemplates,
  scripts: SPECIALTY.scripts,
};

export default hooks;
