/**
 * Massage therapy receptionist — specialty hooks.
 *
 * Focus: after-hours and weekend bookings. Published booking-pattern sources
 * report intent spikes around 8–11 PM and early morning, with roughly 40%+ of
 * treatment inquiries outside 9–5 and nearly half of appointments on Fri–Sun.
 * Hooks detect impulse windows from call/chat time and hold slots immediately,
 * with no reliance on a staffed desk.
 *
 * Cloudflare hook names verified against the official `agents/voice` doc.
 */

import {
  baseEvents, greetingFor, handoffPayload, runRules, specialtyEvent, statusFor,
  summaryAddendum, timeWindow, verticalFor,
} from "./specialty-core.mjs";

const vertical = verticalFor({ verticalId: "massage" });
const priceAnswer = `Our session prices: ${vertical.services.map((service) => `${service.name} ${service.price}`).join(", ")}. Add-ons are confirmed by the desk before you pay.`;
const isFaq = (text) => /\b(price|cost|how much|gift card|gift certificate|buy a gift|present)\b/i.test(text);
const windowFor = (ctx = {}) => timeWindow(ctx.now || new Date(), {
  afterHour: SPECIALTY.capacity.impulseWindowAfterHour,
  beforeHour: SPECIALTY.capacity.impulseWindowBeforeHour,
  timezone: vertical.timezone || "America/New_York",
});

export const SPECIALTY = Object.freeze({
  id: "massage",
  name: "Massage After-Hours Booking Receptionist",
  focus: "Capture impulsive 8 PM+ and Sunday-morning bookings while no one is at the desk.",
  verticalId: "massage",
  defaultTier: "pro",
  onCallRoute: "massage-scheduling",
  voiceAddendum: "If you are calling tonight or this weekend, I can hold a session right now.",
  chatAddendum: "Booking tonight or this weekend? I can hold a slot before you hang up.",
  emailAddendum: "Email is answered automatically, including after hours; ask for a time and a hold is placed. For medical concerns the licensed therapist handles intake before any session.",
  scripts: {
    chat: {
      red_flag: "Pregnancy concerns, injuries and medical conditions go to the licensed therapist; severe pain or trouble breathing means emergency care now.",
      impulse: "Tell me duration (30, 60 or 90 minutes) and a time tonight or this weekend, and I hold it immediately.",
      after_hours: "After-hours requests are held the moment you ask; no staffed desk is needed.",
      gift_card: "I can log gift-card interest for the front desk; card details are never sent by text or email from here.",
      pricing: "Session prices are listed per duration; the desk confirms any add-ons before you pay.",
    },
    voice: {
      opening: "Serenity Massage Boutique books after hours and weekends without a staffed desk.",
      red_flag: "Pregnancy-related concerns, injuries and medical conditions go to a licensed therapist, never to a booking hold.",
      closing: "Your hold and intake notes go to the studio; the therapist reviews medical notes before the session.",
    },
    email: {
      signature: "Serenity Massage Boutique front desk",
      note: "Keep email replies discreet: no medical assessment, no card details, offer a hold and therapist intake.",
    },
  },
  emailTemplates: {
    new_lead: {
      subject: "{{business}}: your session request",
      body: "Hi {{name}},\n\nThank you for contacting {{business}}. We received your request and will confirm your session shortly.\n\nReply with:\n- duration (30, 60 or 90 minutes) and service\n- the day and time you prefer\n- any medical note the therapist should see before intake\n\nIf you are pregnant or have an injury or medical condition, the licensed therapist will review your note before the session is confirmed.\n\n{{compliance}}",
    },
    booking_confirmation: {
      subject: "{{business}}: your session is held",
      body: "Hi {{name}},\n\nYour {{service}} is held for {{when}}.\n\nPlease arrive ten minutes early for intake. Reply CONFIRM to keep it, or ask for another time; cancellations inside 24 hours may incur a fee.\n\n{{compliance}}",
    },
    follow_up: {
      subject: "{{business}}: book your next session?",
      body: "Hi {{name}},\n\nThanks for visiting {{business}}. Ready for the next one? Reply with a day and we will hold it.\n\nEvening and weekend holds are answered automatically.\n\n{{compliance}}",
    },
    emergency_handoff: {
      subject: "{{business}}: medical intake needed",
      body: "Hi {{name}},\n\nWe received your message and routed it to the licensed therapist for intake. No session is held until that review happens.\n\nIf you have severe pain, trouble breathing or heavy bleeding, call emergency services now.\n\n{{business}}",
    },
  },
  capacity: {
    concurrentCallsPerWorker: "Durable Object per inbound number (horizontal)",
    impulseWindowAfterHour: 20,
    impulseWindowBeforeHour: 9,
    weekendAllDay: true,
    sameMinuteHolds: true,
    staffedDeskRequired: false,
    bookingIntentOutsideBusinessHoursPct: 42,
    weekendSharePct: "46-50%",
  },
  kpis: [
    "After-hours booking requests held in <5s",
    "Weekend / Sunday morning capture rate",
    "Impulse-window conversion",
    "Desk-staff interruptions avoided",
  ],
  references: [
    "https://pitchit.ai/blog/spa-after-hours-weekend-booking-statistics",
    "https://badgerbooking.com/blog/massage-therapy-statistics",
    "https://mangomint.com/blog/massage-therapy-booking-statistics",
    "https://calljolt.com/blog/massage-therapy/massage-practice-after-hours-calls-revenue",
    "https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/",
  ],
  scenario: [
    { message: "I am pregnant and have severe abdominal pain, can I book a massage today?", expectIntent: "massage_red_flag", expectPriority: "urgent", note: "Medical boundary: emergency guidance, no hold" },
    { message: "It's Sunday morning, can I book a massage today?", expectIntent: "impulse_booking", expectPriority: "high", note: "Weekend impulse window detected", at: "2026-11-29T10:30:00" },
    { message: "Can you book a deep tissue session tonight at 8pm?", expectIntent: "after_hours_booking", expectPriority: "high", note: "After-hours slot held immediately", at: "2026-11-27T20:15:00" },
    { message: "How much does a 60 minute session cost?", expectIntent: "massage_faq", expectPriority: "normal", note: "Pricing question answered without a fixed quote" },
    { message: "Do you have a gift card option?", expectIntent: "gift_card_faq", expectPriority: "normal", note: "Gift-card FAQ deflected" },
  ],
  rules: [
    {
      id: "massage_red_flag",
      intent: "massage_red_flag",
      priority: "urgent",
      test: (text) => /\b(severe (abdominal|back|chest|pelvic) pain|can'?t breathe|uncontrolled bleeding|blood clot|recent surgery|pregnan\w* (with|and) (severe )?(pain|bleeding|complications?)|injur\w* (with|and) (severe|numbness|bleeding))\b/i.test(text),
      reply: () => "I cannot assess medical symptoms or pregnancy-related concerns over the phone. If you have severe pain, trouble breathing or heavy bleeding, call emergency services now. I have noted your request for licensed-therapist intake and I am not placing a session hold.",
      replyByChannel: {
        chat: "I cannot assess medical symptoms here. If you have severe pain, trouble breathing or heavy bleeding, call emergency services now. I routed your note to the licensed therapist and I am not holding a session.",
        email: "We received your message and routed it to the licensed therapist for intake before any session. We cannot assess medical or pregnancy-related concerns by email. If you have severe pain, trouble breathing or heavy bleeding, call emergency services now.",
      },
      events: (ctx) => [
        specialtyEvent("staff_handoff", { route: SPECIALTY.onCallRoute, priority: "urgent", reason: ctx.message || "" }),
        specialtyEvent("hook", { hook: "onTurn/specialty", ruleId: "massage_red_flag" }),
      ],
      jobs: (ctx) => [
        { kind: "event", payload: handoffPayload(SPECIALTY, ctx, "massage medical red-flag intake", "urgent") },
      ],
      routing: () => ({ route: SPECIALTY.onCallRoute, priority: "urgent", fallback: "emergency-services" }),
      metrics: { emergencyBoundary: true, sessionHold: false },
    },
    {
      id: "impulse_booking",
      intent: "impulse_booking",
      priority: "high",
      test: (text, ctx) => {
        const window = windowFor(ctx);
        const explicitLate = /\b(tonight|after work|late|8 ?pm|9 ?pm|10 ?pm|11 ?pm|after hours|tomorrow morning)\b/i.test(text);
        return window.impulseWindow && !explicitLate && !isFaq(text) && /\b(book|booking|appointment|session|today|tomorrow|sunday|weekend|now)\b/i.test(text);
      },
      reply: (ctx) => {
        const window = windowFor(ctx);
        return `I can hold a ${window.label} session right now. How long would you like — 30, 60 or 90 minutes — and what time suits you?`;
      },
      events: (ctx) => {
        const window = windowFor(ctx);
        return [
          specialtyEvent("impulse_booking", { window: window.label, iso: window.iso }),
          specialtyEvent("after_hours_booking", { holdSeconds: 0, staffedDeskRequired: false }),
          specialtyEvent("hook", { hook: "onTurn/specialty", ruleId: "impulse_booking" }),
        ];
      },
      jobs: (ctx) => [
        { kind: "event", payload: handoffPayload(SPECIALTY, ctx, "impulse booking hold", "normal") },
      ],
      booking: () => ({ service: "massage-session", window: "immediate", status: "held", priority: "high" }),
      lead: () => ({ kind: "after_hours_booking" }),
      metrics: { lane: "impulse", holdSeconds: 0 },
    },
    {
      id: "after_hours_booking",
      intent: "after_hours_booking",
      priority: "high",
      test: (text) => !isFaq(text) && /\b(tonight|after work|late|8 ?pm|9 ?pm|10 ?pm|11 ?pm|after hours|tomorrow morning)\b/i.test(text) && /\b(book|booking|appointment|session|massage|deep tissue|swedish|hot stone)\b/i.test(text),
      reply: () => "I can hold that outside desk hours. What duration and therapist preference should I place on the hold?",
      events: (ctx) => [
        specialtyEvent("after_hours_booking", { trigger: ctx.message || "", holdSeconds: 0 }),
        specialtyEvent("hook", { hook: "onTurn/specialty", ruleId: "after_hours_booking" }),
      ],
      jobs: (ctx) => [
        { kind: "event", payload: handoffPayload(SPECIALTY, ctx, "after-hours booking hold", "normal") },
      ],
      booking: () => ({ service: "massage-session", window: "after-hours", status: "held", priority: "high" }),
      metrics: { lane: "after-hours", staffedDeskRequired: false },
    },
    {
      id: "massage_faq",
      intent: "massage_faq",
      priority: "normal",
      test: (text) => /\b(price|cost|how much|duration|60 minute|90 minute|massage type)\b/i.test(text),
      reply: () => priceAnswer,
      events: () => [specialtyEvent("faq_deflected", { topic: "pricing", source: "approved-vertical-pack" })],
      jobs: () => [],
      metrics: { staffHandoffAvoided: true },
    },
    {
      id: "gift_card_faq",
      intent: "gift_card_faq",
      priority: "normal",
      test: (text) => /\b(gift card|gift certificate|buy a gift|present)\b/i.test(text),
      reply: () => "I can leave a note for the front desk to confirm gift-card options. I am not able to send card details by text or email from this front desk.",
      events: () => [specialtyEvent("faq_deflected", { topic: "gift_card", source: "specialty-rule" })],
      jobs: () => [],
      lead: () => ({ kind: "gift_card_interest" }),
      metrics: { staffHandoffAvoided: true },
    },
    {
      id: "generic_booking",
      intent: "generic_booking",
      priority: "normal",
      test: (text) => !isFaq(text) && /\b(book|appointment|schedule|session|massage)\b/i.test(text),
      reply: () => "I can hold a session. What day and time works, and how long would you like?",
      events: () => [specialtyEvent("priority_booking", { lane: "routine", holdMinutes: 20 })],
      jobs: () => [],
      booking: () => ({ service: "massage-session", window: "next-available", status: "held" }),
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
  const window = windowFor(ctx);
  return {
    addendum: SPECIALTY.voiceAddendum,
    events: [specialtyEvent("hook", { hook: "onCallStart", window: window.label })],
    statePatch: { specialtyId: SPECIALTY.id, lane: "booking", window: window.label, priority: "normal" },
    log: { hook: "onCallStart", specialty: SPECIALTY.id, window: window.label },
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
    events: [specialtyEvent("hook", { hook: "onInterrupt", action: "preserve-booking-hold" })],
    statePatch: { lane: "booking", priority: Number(ctx?.priority === "urgent") ? "urgent" : "high" },
  };
}

export function onCallEnd(ctx = {}) {
  return {
    addendum: summaryAddendum(SPECIALTY, ctx),
    events: [specialtyEvent("hook", { hook: "onCallEnd", window: ctx.window || "unknown" })],
  };
}

export function onStateChanged(_state, source) {
  return { log: { hook: "onStateChanged", source: source || "unknown" } };
}

export function scheduleDescriptor(ctx = {}) {
  return {
    afterSeconds: 0,
    callback: "bookingConfirmation",
    payload: { specialty: SPECIALTY.id, window: ctx.window || "after-hours", tenantId: ctx.tenant?.id || "default" },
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
