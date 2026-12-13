import { afterEach, describe, expect, it, vi } from "vitest";
import { providerChain } from "@/lib/ai/providers";

describe("AI provider routing", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("honors the configured Chat model and routes only through Groq", () => {
    vi.stubEnv("GROQ_API_KEY", "test-groq-key");
    vi.stubEnv("GROQ_MODEL_CHAT", "qwen/qwen3.6-27b");
    vi.stubEnv("OPENROUTER_API_KEY", "test-openrouter-key");
    vi.stubEnv("OPENROUTER_MODEL_CHAT", "should-not-be-used");

    const chain = providerChain("CHAT");
    expect(chain).toHaveLength(1);
    expect(chain[0]).toMatchObject({
      provider: "groq",
      modelName: "qwen/qwen3.6-27b",
    });
  });

  it("uses the verified Chat Mode default when its model variable is absent", () => {
    vi.stubEnv("GROQ_API_KEY", "test-groq-key");
    vi.stubEnv("GROQ_MODEL_CHAT", "");
    expect(providerChain("CHAT")[0]?.modelName).toBe("qwen/qwen3.8-27b");
  });
});
