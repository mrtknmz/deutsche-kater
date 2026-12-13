import "server-only";
import { createGroq } from "@ai-sdk/groq";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import { ApiError } from "@/lib/validation/http";
export function providerChain(kind: "FAST" | "GRADER" | "CHAT") {
  const chain: { provider: string; modelName: string; model: LanguageModel }[] =
    [];
  const groqModel =
    kind === "CHAT"
      ? process.env.GROQ_MODEL_CHAT || "qwen/qwen3.8-27b"
      : process.env[`GROQ_MODEL_${kind}`];
  if (process.env.GROQ_API_KEY && groqModel)
    chain.push({
      provider: "groq",
      modelName: groqModel,
      model: createGroq({ apiKey: process.env.GROQ_API_KEY })(groqModel),
    });
  // Chat Mode is intentionally Groq-only: it shares the existing Groq key and
  // has its own model slot, without changing the normal tutor/grader chains.
  if (kind === "CHAT") {
    if (!chain.length)
      throw new ApiError(
        503,
        "AI_UNAVAILABLE",
        "Chat Mode şu anda bağlı değil. Daha sonra tekrar deneyebilirsin.",
      );
    return chain;
  }
  const routerModel = process.env[`OPENROUTER_MODEL_${kind}`];
  if (process.env.OPENROUTER_API_KEY && routerModel)
    chain.push({
      provider: "openrouter",
      modelName: routerModel,
      model: createOpenRouter({ apiKey: process.env.OPENROUTER_API_KEY })(
        routerModel,
      ),
    });
  const cfModel = process.env[`CLOUDFLARE_AI_MODEL_${kind}`];
  if (
    process.env.CLOUDFLARE_ACCOUNT_ID &&
    process.env.CLOUDFLARE_AI_API_TOKEN &&
    cfModel
  )
    chain.push({
      provider: "cloudflare",
      modelName: cfModel,
      model: createOpenAICompatible({
        name: "cloudflare",
        baseURL: `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/v1`,
        apiKey: process.env.CLOUDFLARE_AI_API_TOKEN,
      })(cfModel),
    });
  if (!chain.length)
    throw new ApiError(
      503,
      "AI_UNAVAILABLE",
      "Tutor şu anda bağlı değil. Yanıtın korunur; daha sonra tekrar deneyebilirsin.",
    );
  return chain;
}
