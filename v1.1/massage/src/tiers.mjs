/**
 * Commercial tiers for the turnkey AI receptionist service.
 * Prices are service prices for the agency, not prices for software licenses.
 */

export const FEATURES = Object.freeze([
  "web_chat",
  "sms_missed_call",
  "faq_answering",
  "lead_capture_email",
  "voice_247",
  "live_booking",
  "crm_sync",
  "call_summaries",
  "sms_followups",
  "custom_workflows",
  "multi_staff_routing",
  "outbound_followups",
  "priority_support",
  "multi_location",
]);

export const TIERS = Object.freeze([
  {
    id: "starter",
    name: "Tier 1 — Starter (Web + SMS)",
    shortName: "Starter",
    setup: { min: 250, max: 500, currency: "USD" },
    retainer: { min: 99, max: 150, currency: "USD" },
    target: "Local practices that need after-hours capture and instant answers without phone automation.",
    features: ["web_chat", "sms_missed_call", "faq_answering", "lead_capture_email"],
    deliverables: [
      "Branded website chat widget",
      "Missed-call back text with opt-out handling",
      "FAQ answer set for the practice",
      "Lead capture to email and CSV export",
      "Monthly performance summary",
    ],
    exclusions: ["No AI phone answering", "No live calendar booking", "No CRM sync", "No call summaries"],
  },
  {
    id: "pro",
    name: "Tier 2 — Pro (Full Voice + Booking)",
    shortName: "Pro",
    setup: { min: 500, max: 1000, currency: "USD" },
    retainer: { min: 250, max: 400, currency: "USD" },
    target: "High-value practices that want 24/7 phone coverage and real appointment booking.",
    features: [
      "web_chat", "sms_missed_call", "faq_answering", "lead_capture_email",
      "voice_247", "live_booking", "crm_sync", "call_summaries", "sms_followups",
    ],
    deliverables: [
      "Everything in Starter",
      "24/7 AI phone receptionist on Twilio or Telnyx",
      "Live calendar availability and booking",
      "CRM sync with field mapping",
      "Call summaries and action items",
      "Automated SMS follow-up after calls and missed calls",
    ],
    exclusions: ["No multi-location routing", "No bespoke outbound campaigns"],
  },
  {
    id: "custom",
    name: "Tier 3 — Custom / Multi-location",
    shortName: "Custom",
    setup: { min: 1500, max: null, currency: "USD" },
    retainer: { min: 500, max: null, currency: "USD" },
    target: "Groups, multi-provider clinics and high-ticket practices with non-standard workflows.",
    features: [...FEATURES],
    deliverables: [
      "Everything in Pro",
      "Custom workflow design and escalation rules",
      "Multi-staff and multi-location routing",
      "Outbound follow-up campaigns",
      "Priority support and monthly workflow review",
      "Custom integrations and reporting",
    ],
    exclusions: ["Scope and pricing agreed in writing per location"],
  },
]);

export function resolveTier(id = "starter") {
  return TIERS.find((tier) => tier.id === id) || TIERS[0];
}

export function hasFeature(tierId, feature) {
  const tier = resolveTier(tierId);
  return tier.features.includes(feature);
}

export function featureGate(tierId, feature) {
  return hasFeature(tierId, feature)
    ? { allowed: true, tier: resolveTier(tierId).shortName }
    : {
        allowed: false,
        tier: resolveTier(tierId).shortName,
        message: `That capability is not in the ${resolveTier(tierId).shortName} package. It is included in the next tier up.`,
      };
}

export function pricingSummary() {
  return TIERS.map((tier) => ({
    id: tier.id,
    name: tier.name,
    setup: `${tier.setup.min}-${tier.setup.max ?? "more"} ${tier.setup.currency}`,
    retainer: `${tier.retainer.min}-${tier.retainer.max ?? "more"} ${tier.retainer.currency}/${tier.retainer.currency === "USD" ? "mo" : "period"}`,
    features: tier.features,
  }));
}
