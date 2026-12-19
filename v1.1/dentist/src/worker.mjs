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
import { safeEqual } from "./integrations.mjs";
import { agentCatalog } from "./agent-meta.mjs";
import specialtyHooks from "./specialty.mjs";

export { ReceptionistAgent, PhoneReceptionistAgent };

function twilioVoice(request, env, verified = {}) {
  const url = new URL(request.url);
  const to = verified.to || normalizePhoneNumber(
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
    authorize: async (tokenRequest) => {
      if (env.ALLOW_UNAUTHENTICATED_ADMIN === "true") return true;
      const expected = env.VOICE_UPGRADE_TOKEN || env.ADMIN_TOKEN || "";
      const supplied = tokenRequest.headers.get("x-voice-token") || tokenRequest.headers.get("x-admin-token") || "";
      return Boolean(expected) && safeEqual(supplied, expected);
    },
    allowedOrigins: env.ALLOWED_ORIGIN ? [env.ALLOWED_ORIGIN] : undefined,
  });
  return endpoint.handleRequest(request);
}

async function agentConnectGuard(request, route, env) {
  if (env.ALLOW_UNAUTHENTICATED_ADMIN !== "true") {
    const expected = env.VOICE_UPGRADE_TOKEN || env.ADMIN_TOKEN || "";
    const supplied = request.headers.get("x-voice-token") || request.headers.get("x-admin-token") || "";
    if (!expected || !safeEqual(supplied, expected)) return new Response("Unauthorized", { status: 401 });
  }
  if (route.className === "PHONE_RECEPTIONIST") {
    const to = normalizePhoneNumber(route.name);
    if (!to) return new Response("Invalid voice target", { status: 400 });
    if (env.DB) {
      const tenant = await createTenantResolver(env).resolveByToNumber(to);
      if (tenant.source === "d1-miss") return new Response("Unknown voice target", { status: 403 });
    }
  }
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
      routeAgent: (agentRequest, agentEnv) => routeAgentRequest(agentRequest, agentEnv, {
        onBeforeConnect: (connectRequest, route) => agentConnectGuard(connectRequest, route, agentEnv),
      }),
    });
  },

  email(message, env, ctx) {
    return core.email(message, env, ctx, {
      tenantResolver: createTenantResolver(env),
      specialty: specialtyHooks,
    });
  },

  queue(batch, env, ctx) {
    return core.queue(batch, env, ctx);
  },
};
