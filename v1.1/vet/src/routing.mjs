/**
 * Multi-location and multi-staff routing for Custom tier deployments.
 * The scoring is intentionally deterministic so sales demos, tests and the
 * deployed Worker produce the same explanation for the same input.
 */

import { featureGate } from "./tiers.mjs";

export const LOCATIONS = Object.freeze([
  { id: "main", label: "Main clinic", region: "central", phone: "+1-512-555-0100" },
  { id: "north", label: "North clinic", region: "north", phone: "+1-512-555-0101" },
  { id: "west", label: "West clinic", region: "west", phone: "+1-512-555-0102" },
]);

export const STAFF = Object.freeze([
  { id: "sarah", name: "Sarah", role: "Patient coordinator", locationId: "main", specialties: ["hygiene", "exam", "general"] },
  { id: "marcus", name: "Marcus", role: "Senior coordinator", locationId: "north", specialties: ["whitening", "exam", "general"] },
  { id: "priya", name: "Priya", role: "Urgent care coordinator", locationId: "main", specialties: ["tooth-pain", "urgent", "triage"] },
  { id: "elena", name: "Elena", role: "Billing specialist", locationId: "west", specialties: ["pricing", "insurance", "general"] },
]);

export function resolveLocation(id = "main") {
  return LOCATIONS.find((location) => location.id === id) || LOCATIONS[0];
}

function scoreStaff(member, { serviceId, intent, locationId }) {
  let score = 0;
  if (member.locationId === locationId) score += 4;
  if (serviceId && member.specialties.includes(serviceId)) score += 5;
  if (intent === "pricing" && member.specialties.includes("pricing")) score += 3;
  if (intent === "emergency" && member.specialties.some((item) => ["urgent", "triage"].includes(item))) score += 5;
  if (intent === "booking" && member.role.includes("coordinator")) score += 2;
  if (member.specialties.includes("general")) score += 1;
  return score;
}

export function routeInquiry({
  verticalId = "dental",
  tierId = "starter",
  serviceId = null,
  intent = "small_talk",
  locationId = "main",
} = {}) {
  const requestedGate = featureGate(tierId, "multi_staff_routing");
  const locationGate = featureGate(tierId, "multi_location");
  const gates = [requestedGate, locationGate].filter((gate) => !gate.allowed);

  if (gates.length) {
    return {
      allowed: false,
      message: gates[0].message,
      gates,
      location: null,
      staff: null,
    };
  }

  const ranked = [...STAFF]
    .map((member) => ({ member, score: scoreStaff(member, { serviceId, intent, locationId }) }))
    .sort((a, b) => b.score - a.score || a.member.id.localeCompare(b.member.id));

  const chosen = ranked[0].member;
  return {
    allowed: true,
    message: `Routed to ${chosen.name} at ${resolveLocation(chosen.locationId).label}.`,
    gates: [],
    location: resolveLocation(chosen.locationId),
    staff: chosen,
    ranked: ranked.map((item) => ({ id: item.member.id, score: item.score })),
    reason: intent === "emergency" ? "Urgent escalation priority" : `Best match for ${serviceId || intent}`,
  };
}

export function locationList() {
  return LOCATIONS.map(({ id, label, region, phone }) => ({ id, label, region, phone }));
}
