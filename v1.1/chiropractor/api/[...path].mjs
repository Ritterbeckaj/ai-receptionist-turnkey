/**
 * Vercel Edge Function adapter for the provider-neutral Worker core.
 *
 * Deploys /api/* (chat, missed-call, call-summary, routing, events, compliance
 * tenant resolution) to Vercel Edge. Static UI is served from public/.
 * Cloudflare-only bindings are absent here, so the same code runs in dry-run
 * mode with an in-process event store. Voice/D1/Queues require Cloudflare.
 */
export const config = { runtime: "edge" };

import core from "../src/worker-core.mjs";

export default function handler(request) {
  return core.fetch(request, process.env || {}, {});
}
