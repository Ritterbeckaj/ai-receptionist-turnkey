/**
 * Cloudflare Worker entrypoint.
 *
 * The deployed Worker uses the official Agents SDK and telephony adapters.
 * All provider-neutral routing lives in worker-core.mjs so the same contract
 * can be verified under Node without loading cloudflare: modules.
 */

import { routeAgentRequest } from "agents";
import { TwilioAdapter } from "@cloudflare/voice-twilio";
import { TelnyxJWTEndpoint } from "@cloudflare/voice-telnyx";

import core from "./worker-core.mjs";
import { ReceptionistAgent, PhoneReceptionistAgent } from "./agent.mjs";
import { phraseWithModel } from "./phrasing.mjs";
import { createTenantResolver, normalizePhoneNumber } from "./tenants.mjs";
import { agentCatalog } from "./agent-meta.mjs";
import specialtyHooks from "./specialty.mjs";

export { ReceptionistAgent, PhoneReceptionistAgent };

function twilioVoice(request, env) {
  const url = new URL(request.url);
  const to = normalizePhoneNumber(
    url.searchParams.get("To")
    || url.searchParams.get("Called")
    || request.headers.get("x-twilio-called")
    || "",
  );
  const options = to ? { instanceName: to } : undefined;
  return TwilioAdapter.handleRequest(request, env, "PHONE_RECEPTIONIST", options);
}

async function telnyxToken(request, env) {
  const endpoint = new TelnyxJWTEndpoint({
    apiKey: env.TELNYX_API_KEY,
    credentialConnectionId: env.TELNYX_CREDENTIAL_CONNECTION_ID,
    authorize: async () => true, // admin authorization is enforced in worker-core
    allowedOrigins: env.ALLOWED_ORIGIN ? [env.ALLOWED_ORIGIN] : undefined,
  });
  return endpoint.handleRequest(request);
}

export default {
  fetch(request, env, ctx) {
    return core.fetch(request, env, ctx, {
      tenantResolver: createTenantResolver(env),
      phrase: (result, verticalId, context) => phraseWithModel(env, result, verticalId, context),
      agentCatalog,
      specialty: specialtyHooks,
      decide: specialtyHooks.decide,
      specialtyStatus: () => specialtyHooks.status(),
      twilioVoice,
      telnyxToken,
      routeAgent: (agentRequest, agentEnv) => routeAgentRequest(agentRequest, agentEnv),
    });
  },

  queue(batch, env, ctx) {
    return core.queue(batch, env, ctx);
  },
};
