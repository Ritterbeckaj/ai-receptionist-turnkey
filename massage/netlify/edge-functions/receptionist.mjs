/**
 * Netlify Edge Function adapter for /api/* using the same Worker core.
 * Netlify Edge runs Deno; D1/Agents/Queues are not available, so this target
 * serves the credential-free API and static UI. Use Cloudflare for voice.
 */
export const config = { path: "/api/*" };

import core from "../../src/worker-core.mjs";

export default async (request) => core.fetch(request, Deno.env.toObject(), {});
