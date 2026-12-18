/**
 * Core receptionist logic. Deterministic, credential-free and shared by the
 * Worker API, the Node demo server and the offline test suite.
 *
 * All facts, gates, events and side-effect declarations are decided here.
 * An LLM may only rephrase the final text (see phrasing.mjs).
 */

import { featureGate, resolveTier } from "./tiers.mjs";
import { resolveVertical } from "./verticals.mjs";
import { complianceForTenant, composeGreeting, complianceEvents } from "./compliance.mjs";

const DAY_WORDS = {
  sunday: "Sunday", monday: "Monday", tuesday: "Tuesday", wednesday: "Wednesday",
  thursday: "Thursday", friday: "Friday", saturday: "Saturday", today: "today", tomorrow: "tomorrow",
};

const EMERGENCY_RE = /\b(emergency|911|ambulance|can't breathe|cannot breathe|trouble breathing|severe bleeding|seizure|unconscious|overdose|poison|swelling|fever|trauma)\b/i;
const HUMAN_RE = /\b(human|real person|speak to a person|talk to a person|manager|supervisor|representative)\b/i;
const BOOKING_RE = /\b(book|booking|appointment|schedule|reserve|available|opening|slot|come in|visit)\b/i;
const PRICE_RE = /\b(price|cost|fee|how much|insurance|coverage|pay|payment)\b/i;
const CALLBACK_RE = /\b(call me|callback|call back|text me|text back|missed call|missed your call)\b/i;
export const OPT_OUT_RE = /^\s*(?:stop(?:\s+all)?|stopall|unsubscribe|end|quit|cancel|revoke|opt[\s-]?out)\s*[.!]?\s*$/i;

export function normalize(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9\s@.+-]/g, " ").replace(/\s+/g, " ").trim();
}

export function isOptOut(text) {
  const normalized = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return OPT_OUT_RE.test(normalized);
}

export function detectIntent(message, verticalId = "dental") {
  const text = normalize(message);
  const vertical = resolveVertical(verticalId);

  if (isOptOut(text)) return { intent: "opt_out", confidence: 1 };
  if (EMERGENCY_RE.test(text)) return { intent: "emergency", confidence: 0.98 };
  if (CALLBACK_RE.test(text)) return { intent: "callback", confidence: 0.9 };
  if (BOOKING_RE.test(text)) return { intent: "booking", confidence: 0.86 };
  if (HUMAN_RE.test(text)) return { intent: "human", confidence: 0.92 };

  for (const item of vertical.faq) {
    const words = normalize(item.q).split(" ").filter((word) => word.length > 3);
    if (words.some((word) => text.includes(word))) return { intent: "faq", confidence: 0.75, faq: item };
  }

  if (PRICE_RE.test(text)) return { intent: "pricing", confidence: 0.8 };
  return { intent: "small_talk", confidence: 0.5 };
}

export function extractLead(text) {
  const raw = String(text || "");
  const phoneMatch = raw.match(/(?:\+?\d[\d().\-\s]{7,}\d)/);
  const emailMatch = raw.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);
  const nameMatch = raw.match(/\b(?:my name is|i am|i'm|this is)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/i);
  return {
    name: nameMatch ? nameMatch[1] : null,
    phone: phoneMatch ? phoneMatch[0].trim() : null,
    email: emailMatch ? emailMatch[0] : null,
  };
}

export function extractSlot(text) {
  const textNorm = normalize(text);
  let day = null;
  for (const [key, label] of Object.entries(DAY_WORDS)) {
    if (new RegExp(`\\b${key}\\b`).test(textNorm)) {
      day = label;
      break;
    }
  }
  const timeMatch = textNorm.match(/\b(?:at|around|for)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/);
  let time = null;
  if (timeMatch) {
    let hour = Number(timeMatch[1]);
    const minute = timeMatch[2] || "00";
    const meridiem = timeMatch[3];
    if (meridiem === "pm" && hour < 12) hour += 12;
    if (meridiem === "am" && hour === 12) hour = 0;
    if (hour >= 8 && hour <= 19) time = `${String(hour).padStart(2, "0")}:${minute}`;
  }
  return { day, time };
}

export function slotsFor(verticalId = "dental", day = null) {
  const vertical = resolveVertical(verticalId);
  const isShortDay = /sat|weekend/i.test(String(day || ""));
  const base = isShortDay ? ["09:00", "10:00", "11:30", "13:00"] : ["09:00", "10:30", "12:00", "14:00", "15:30"];
  return base.map((time) => ({ time, timezone: vertical.timezone, label: `${time} ${vertical.timezone}` }));
}

function faqAnswer(vertical, message) {
  const normalizedQuestion = normalize(message);
  const match = vertical.faq.find((item) => {
    const words = normalize(item.q).split(" ").filter((word) => word.length > 3);
    return words.some((word) => normalizedQuestion.includes(word));
  });
  return match?.a || `I can connect you with the team to confirm that. ${vertical.compliance}`;
}

function withGreeting(greeting, text) {
  return `${greeting} ${String(text || "").trim()}`.trim();
}

/**
 * Returns a response plus structured events. Every event is inspectable by
 * the demo reveal and the admin dashboard.
 */
function answerCore({
  message,
  verticalId = "dental",
  tierId = "starter",
  sessionId = "session-demo",
  tenant = null,
  compliance = null,
  greeting = "",
  channel = "voice",
} = {}) {
  let vertical = resolveVertical(verticalId);
  if (tenant) {
    vertical = {
      ...vertical,
      businessName: tenant.businessName || vertical.businessName,
      hours: tenant.businessHours || vertical.hours,
      timezone: tenant.timezone || vertical.timezone,
    };
  }
  const activeCompliance = compliance || complianceForTenant(tenant || {});
  const spokenGreeting = greeting || composeGreeting(
    tenant?.greetingOverride || vertical.greeting,
    activeCompliance,
    channel,
  );
  const tier = resolveTier(tierId);
  const detection = detectIntent(message, vertical.id);
  const lead = extractLead(message);
  const events = tenant ? [...complianceEvents(activeCompliance, "pending")] : [];
  let booking = null;

  if (detection.intent === "opt_out") {
    events.push({ type: "opt_out", channel: "sms", label: "SMS opt-out honored", detail: "Number suppressed for future automated texts." });
    return {
      intent: detection.intent,
      text: "Understood. You will not receive further automated texts from us.",
      events, lead, booking, sessionId, greeting: spokenGreeting, channel,
    };
  }

  if (detection.intent === "emergency") {
    events.push({
      type: "escalation", channel: "voice",
      label: "Emergency escalation",
      detail: vertical.escalation,
    });
    return {
      intent: detection.intent,
      text: `I am sorry this is happening. ${vertical.escalation} If this is immediately life-threatening, call emergency services now. ${vertical.compliance}`,
      events, lead, booking, sessionId, greeting: spokenGreeting, channel,
    };
  }

  if (detection.intent === "human") {
    events.push({ type: "escalation", channel: "chat", label: "Human handoff requested", detail: "Conversation flagged for the front desk." });
    return {
      intent: detection.intent,
      text: "Of course. I have flagged this for the team. If you leave your name and number, we will follow up shortly.",
      events, lead, booking, sessionId, greeting: spokenGreeting, channel,
    };
  }

  if (detection.intent === "callback") {
    const gate = featureGate(tier.id, "sms_missed_call");
    if (!gate.allowed) {
      events.push({ type: "feature_gate", channel: "system", label: "Feature not included", detail: gate.message });
      return { intent: detection.intent, text: gate.message, events, lead, booking, sessionId, greeting: spokenGreeting, channel };
    }
    const slots = slotsFor(vertical.id);
    events.push({
      type: "sms", channel: "sms", label: "Automatic text-back",
      detail: `Sent: ${vertical.sms} Next openings: ${slots.slice(0, 3).map((slot) => slot.time).join(", ")}`,
    });
    return {
      intent: detection.intent,
      text: `I just texted you the next openings: ${slots.slice(0, 3).map((slot) => slot.time).join(", ")}. Reply with the time you want and I will hold it.`,
      events, lead, booking, sessionId, greeting: spokenGreeting, channel,
    };
  }

  if (detection.intent === "booking") {
    const gate = featureGate(tier.id, "live_booking");
    if (lead.name || lead.phone || lead.email) {
      events.push({ type: "lead", channel: "chat", label: "Lead captured", detail: JSON.stringify(lead) });
    }
    if (!gate.allowed) {
      events.push({ type: "feature_gate", channel: "system", label: "Booking not in tier", detail: gate.message });
      return {
        intent: detection.intent,
        text: `I can capture your details and have the team confirm a time. ${gate.message} ${vertical.bookingPrompt}`,
        events, lead, booking, sessionId, greeting: spokenGreeting, channel,
      };
    }
    const slot = extractSlot(message);
    const slots = slotsFor(vertical.id, slot.day);
    booking = {
      id: `bk-${sessionId}-${slots.length}`,
      service: vertical.services[0].name,
      requestedDay: slot.day || "next available day",
      requestedTime: slot.time || slots[0].time,
      offered: slots.map((item) => item.time),
      timezone: vertical.timezone,
      status: "held",
      customer: lead,
    };
    events.push({
      type: "booking", channel: "chat", label: "Appointment held",
      detail: `${booking.service} on ${booking.requestedDay} near ${booking.requestedTime} ${booking.timezone}`,
    });
    return {
      intent: detection.intent,
      text: `I can hold ${booking.service} on ${booking.requestedDay} near ${booking.requestedTime}. Other times are ${slots.slice(1, 4).map((item) => item.time).join(", ")}. Can I confirm with ${lead.name || "you"}?`,
      events, lead, booking, sessionId, greeting: spokenGreeting, channel,
    };
  }

  if (detection.intent === "pricing" || detection.intent === "faq") {
    const text = faqAnswer(vertical, message);
    events.push({ type: "faq", channel: "chat", label: "FAQ answered", detail: message });
    return { intent: detection.intent, text, events, lead, booking, sessionId, greeting: spokenGreeting, channel };
  }

  return {
    intent: "small_talk",
    text: vertical.bookingPrompt,
    events,
    lead,
    booking,
    sessionId,
    greeting: spokenGreeting,
    channel,
  };
}

/** Public answer entrypoint: adds tenant, compliance and greeting metadata to every path. */
export function answer(input = {}) {
  const tenant = input.tenant || null;
  const compliance = input.compliance || complianceForTenant(tenant || {});
  const channel = input.channel || "voice";
  const base = resolveVertical(input.verticalId || tenant?.verticalId || "dental");
  let greeting = composeGreeting(
    tenant?.greetingOverride || base.greeting,
    compliance,
    channel,
  );
  if (tenant?.businessName) greeting = greeting.replace(base.businessName, tenant.businessName);
  const result = answerCore({ ...input, tenant, compliance, greeting, channel });
  return {
    ...result,
    text: withGreeting(greeting, result.text),
    greeting,
    tenantId: tenant?.id || null,
    compliance,
  };
}

export function handleMissedCall({
  verticalId = "dental",
  tierId = "starter",
  phone = null,
  optedOut = false,
  sessionId = "missed-call",
  tenant = null,
  compliance = null,
  channel = "sms",
} = {}) {
  let vertical = resolveVertical(verticalId);
  if (tenant?.businessName) vertical = { ...vertical, businessName: tenant.businessName };
  const activeCompliance = compliance || complianceForTenant(tenant || {});
  const disclosure = activeCompliance.aiDisclosureRequired ? `${activeCompliance.aiDisclosureText} ` : "";
  const body = `${disclosure}${vertical.sms}`;
  const baseEvents = tenant ? [...complianceEvents(activeCompliance, "pending")] : [];
  const gate = featureGate(tierId, "sms_missed_call");
  if (!gate.allowed) {
    return {
      sent: false,
      body: null,
      events: [...baseEvents, { type: "feature_gate", channel: "system", label: "Missed-call text not included", detail: gate.message }],
      sessionId,
    };
  }
  if (optedOut) {
    return {
      sent: false,
      body: null,
      events: [...baseEvents, { type: "opt_out", channel: "sms", label: "Opt-out suppressed text", detail: "No automated SMS sent." }],
      sessionId,
    };
  }
  return {
    sent: true,
    body,
    tenantId: tenant?.id || null,
    compliance: activeCompliance,
    events: [...baseEvents, {
      type: "sms", channel: "sms", label: "Missed-call back text",
      detail: `${body}${phone ? ` To: ${phone}` : ""}`,
    }],
    sessionId,
    channel,
  };
}

export function createCallSummary({
  verticalId = "dental",
  tierId = "starter",
  transcript = [],
  outcome = null,
  tenant = null,
  compliance = null,
} = {}) {
  let vertical = resolveVertical(verticalId);
  if (tenant?.businessName) vertical = { ...vertical, businessName: tenant.businessName };
  const activeCompliance = compliance || complianceForTenant(tenant || {});
  const tier = resolveTier(tierId);
  const callerText = transcript.filter((turn) => turn.role === "caller").map((turn) => turn.text).join(" ");
  const detection = detectIntent(callerText || "general inquiry", vertical.id);
  const lead = extractLead(callerText);
  const gate = featureGate(tier.id, "call_summaries");

  return {
    id: `call-${vertical.id}-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`}`,
    tenantId: tenant?.id || null,
    business: vertical.businessName,
    caller: lead.name || "Unknown caller",
    phone: lead.phone || null,
    reason: detection.intent,
    outcome: outcome?.text || "Conversation captured; follow-up required.",
    booking: outcome?.booking || null,
    actionItems: [
      gate.allowed ? "Send summary to configured CRM and email" : "Call summary not included in tier",
      detection.intent === "emergency" ? "Urgent: verify escalation was completed" : "Confirm next step with caller",
      lead.phone ? "Store consent status before future SMS" : "Collect phone number on next contact",
      activeCompliance.needsExplicitConsent ? "Verify explicit recording consent before storing audio" : "Recording disclaimer already announced",
    ],
    riskFlags: detection.intent === "emergency" ? ["emergency language detected"] : [],
    disclaimer: vertical.compliance,
    compliance: activeCompliance,
    sentTo: gate.allowed ? ["crm", "email"] : [],
    tier: tier.shortName,
  };
}

export function crmSyncPayload({ verticalId = "dental", lead = {}, source = "chat", intent = "small_talk", tenantId = null } = {}) {
  const vertical = resolveVertical(verticalId);
  return {
    provider: "generic-crm",
    object: "contact",
    fields: {
      lifecycle_stage: intent === "booking" ? "appointment_requested" : "lead",
      firstname: lead.name ? lead.name.split(" ")[0] : null,
      lastname: lead.name ? lead.name.split(" ").slice(1).join(" ") : null,
      phone: lead.phone || null,
      email: lead.email || null,
      source,
      tenant_id: tenantId,
      business: vertical.businessName,
      owner: "ai-receptionist",
      notes: `Intent: ${intent}. ${vertical.compliance}`,
    },
  };
}

export function composeFollowUp({ verticalId = "dental", lead = {}, kind = "post_call" } = {}) {
  const vertical = resolveVertical(verticalId);
  const name = lead.name ? `, ${lead.name.split(" ")[0]}` : "";
  const body = kind === "outbound"
    ? `Hi${name}, this is ${vertical.businessName} following up on your request. Reply YES for times or call us during business hours. Reply STOP to opt out.`
    : `Hi${name}, thanks for contacting ${vertical.businessName}. We saved your details and will confirm the next step. Reply STOP to opt out.`;
  return { kind, body, business: vertical.businessName };
}
