/**
 * Optional AI phrasing layer.
 *
 * The deterministic receptionist answer is the source of truth. This module
 * only rewrites wording when USE_AI_PHRASE=true; it never decides what facts,
 * events, jobs or escalations happen.
 */

import { createAI } from "agents/models/ai-sdk";
import { generateText } from "ai";

import { buildAgentSystemPrompt, buildGroundedMessage } from "./prompt.mjs";

function log(env, event, detail = {}) {
  console.log(JSON.stringify({ product: "ai-receptionist", event, ...detail }));
}

export async function phraseWithModel(env = {}, result = {}, verticalId = "dental", context = {}) {
  if (env.USE_AI_PHRASE !== "true" || !env.AI) return result.text;
  try {
    const ai = createAI({
      binding: env.AI,
      gateway: env.AI_GATEWAY_ID || "default",
    });
    const model = ai(env.MODEL_ID || "@cf/meta/llama-3.1-8b-instruct");
    const promptOptions = {
      tenant: context.tenant || result.tenant || null,
      compliance: context.compliance || result.compliance || null,
    };
    const response = await generateText({
      model,
      system: buildAgentSystemPrompt(verticalId, result.tierId || context.tierId || env.DEFAULT_TIER || "starter", promptOptions),
      prompt: buildGroundedMessage(result, verticalId, promptOptions),
      maxOutputTokens: 300,
      abortSignal: AbortSignal.timeout(8000),
    });
    const text = String(response.text || "").trim();
    return text || result.text;
  } catch (error) {
    log(env, "phrase_fallback", { reason: String(error?.message || error) });
    return result.text;
  }
}
