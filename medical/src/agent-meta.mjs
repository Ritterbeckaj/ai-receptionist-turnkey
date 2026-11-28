/**
 * Provider-neutral Agent metadata. Safe to import from Node tests and the
 * Worker core; it does not load Cloudflare-only voice modules.
 */

import { buildAgentSystemPrompt } from "./prompt.mjs";
import { detectIntent } from "./receptionist.mjs";
import { resolveTier } from "./tiers.mjs";
import { routeInquiry } from "./routing.mjs";

export function agentCatalog() {
  return {
    text: {
      class: "ReceptionistAgent",
      routes: [
        "/agents/RECEPTIONIST/<tenant|session>/chat",
        "/agents/RECEPTIONIST/<tenant|session>/configure",
        "/agents/RECEPTIONIST/<tenant|session>/state",
      ],
    },
    voice: {
      class: "PhoneReceptionistAgent",
      routes: ["/agents/PHONE_RECEPTIONIST/<normalized-To-number>", "/twilio/voice?To=<number>"],
      browserBridge: "Telnyx WebRTC via /api/telnyx/token",
      tenantKey: "inbound To number, normalized to E.164",
    },
    systemPromptExample: buildAgentSystemPrompt("dental", "pro"),
    intentExample: detectIntent("Can I book a cleaning tomorrow at 10am?"),
    tierExample: resolveTier("pro").shortName,
    routingExample: routeInquiry({ tierId: "custom", serviceId: "whitening", intent: "booking" }),
  };
}
