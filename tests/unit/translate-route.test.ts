import { beforeEach, describe, expect, it, vi } from "vitest";
const harness = vi.hoisted(() => ({
  live: vi.fn(),
  limit: vi.fn(),
  member: vi.fn(),
  read: vi.fn(),
}));
vi.mock("@/lib/auth/member", () => ({ getMember: harness.member }));
vi.mock("@/lib/db/actions", () => ({ rateLimit: harness.limit }));
vi.mock("@/lib/ai/gemini-live", async (original) => ({
  ...(await original<typeof import("@/lib/ai/gemini-live")>()),
  requestGeminiLiveTool: harness.live,
  pronounceWithGeminiLive: harness.read,
}));
import { POST } from "@/app/api/translate/route";
import { POST as audio } from "@/app/api/translate/audio/route";
import { ApiError } from "@/lib/validation/http";
import { GeminiLiveError } from "@/lib/ai/gemini-live";

const input = { text: "Günaydın.", source: "tr", target: "de" };
function request(body: unknown = input, origin = "https://app.test") {
  return new Request("https://app.test/api/translate", {
    method: "POST",
    headers: { "content-type": "application/json", host: "app.test", origin },
    body: JSON.stringify(body),
  });
}
describe("translation API route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    harness.member.mockResolvedValue({ userId: "member-1" });
    harness.live.mockResolvedValue({ translatedText: "Guten Morgen." });
  });
  it("retains the UI response contract through Live and keeps request text out of URLs", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      translatedText: "Guten Morgen.",
    });
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(harness.live).toHaveBeenCalledOnce();
    const call = harness.live.mock.calls[0]![0];
    expect(call.turns).toEqual([{ role: "user", text: JSON.stringify(input) }]);
  });
  it("rejects invalid language pairs, wrong origins and anonymous requests before using Google", async () => {
    expect((await POST(request({ ...input, target: "tr" }))).status).toBe(400);
    expect((await POST(request(input, "https://unrelated.test"))).status).toBe(
      403,
    );
    harness.member.mockRejectedValue(
      new ApiError(401, "LOGIN_REQUIRED", "Oturum açmalısın."),
    );
    expect((await POST(request())).status).toBe(401);
    expect(harness.live).not.toHaveBeenCalled();
  });
  it("returns a safe, retryable error without calling legacy translation mirrors", async () => {
    harness.live.mockRejectedValue(new Error("private provider detail"));
    const response = await POST(request());
    expect(response.status).toBe(503);
    const body = await response.text();
    expect(body).toContain("TRANSLATION_UNAVAILABLE");
    expect(body).not.toContain("private provider detail");
    expect(harness.live).toHaveBeenCalledOnce();
  });
});

describe("translation pronunciation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    harness.member.mockResolvedValue({ userId: "member-1" });
  });
  it.each([
    ["de", "Guten Morgen.", "de-DE"],
    ["tr", "Günaydın.", "tr-TR"],
  ])(
    "returns only a private WAV for %s and keeps the language of the selected text",
    async (language, text, locale) => {
      const bytes = Buffer.alloc(48);
      bytes.write("RIFF");
      bytes.writeUInt32LE(40, 4);
      bytes.write("WAVEfmt ", 8);
      bytes.writeUInt32LE(16, 16);
      bytes.writeUInt16LE(1, 20);
      bytes.writeUInt16LE(1, 22);
      bytes.writeUInt32LE(24000, 24);
      bytes.writeUInt32LE(48000, 28);
      bytes.writeUInt16LE(2, 32);
      bytes.writeUInt16LE(16, 34);
      bytes.write("data", 36);
      bytes.writeUInt32LE(4, 40);
      harness.read.mockResolvedValue(bytes);
      const input = request({ language, text: " " + text + " " });
      const response = await audio(input);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("content-type")).toBe("audio/wav");
      expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
      expect(harness.read).toHaveBeenCalledWith(text, locale, input.signal);
      expect(harness.limit).toHaveBeenCalledOnce();
    },
  );
  it("rejects other origins, non-members, personal data and unsupported input before synthesis", async () => {
    expect(
      (
        await audio(
          request({ language: "de", text: "Hallo" }, "https://other.test"),
        )
      ).status,
    ).toBe(403);
    expect(
      (await audio(request({ language: "en", text: "Hello" }))).status,
    ).toBe(400);
    expect(
      (await audio(request({ language: "de", text: "a".repeat(1201) }))).status,
    ).toBe(400);
    const patient = await audio(
      request({ language: "de", text: "Patientenname: Max Muster" }),
    );
    expect(patient.status).toBe(400);
    expect(await patient.json()).toHaveProperty("code", "PATIENT_IDENTIFIER");
    harness.member.mockRejectedValue(
      new ApiError(401, "LOGIN_REQUIRED", "Oturum açmalısın."),
    );
    expect(
      (await audio(request({ language: "de", text: "Hallo" }))).status,
    ).toBe(401);
    expect(harness.read).not.toHaveBeenCalled();
  });
  it("discards a nonmatching reading instead of serving incorrect pronunciation", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      harness.read.mockRejectedValue(
        new GeminiLiveError("LIVE_AUDIO_MISMATCH"),
      );
      const response = await audio(
        request({ language: "de", text: "Guten Morgen." }),
      );
      expect(response.status).toBe(422);
      expect(await response.json()).toHaveProperty(
        "code",
        "AUDIO_TEXT_MISMATCH",
      );
    } finally {
      log.mockRestore();
    }
  });
});
