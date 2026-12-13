import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { LESSON_NARRATION_SYSTEM } from "@/lib/ai/lesson-narration-voice";
import {
  GEMINI_LIVE,
  narrateWithGeminiLive,
  pronounceWithGeminiLive,
  readWithGeminiLive,
  requestGeminiLiveTool,
  sameLessonWords,
} from "@/lib/ai/gemini-live";

const sockets: FakeSocket[] = [];
class FakeSocket {
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror = null;
  onclose: (() => void) | null = null;
  binaryType = "";
  closed = false;
  constructor(public url: URL) {
    sockets.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.closed = true;
  }
  emit(data: object) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }
}
const tool = {
  name: "answer",
  description: "Return the answer",
  schema: z.object({ text: z.string().min(1) }).strict(),
};
const basic = {
  system: "book context",
  turns: [{ role: "user" as const, text: "question" }],
  maxOutputTokens: 64,
  timeoutMs: 5000,
  tool,
};
const toolCall = (args: unknown, name = "answer") => ({
  toolCall: { functionCalls: [{ name, id: "call-1", args }] },
});
async function ready(attempt = 1) {
  await vi.waitFor(() => expect(sockets).toHaveLength(attempt));
  const socket = sockets[attempt - 1]!;
  socket.onopen?.();
  socket.emit({ setupComplete: {} });
  return socket;
}
describe("Gemini Live transport", () => {
  beforeEach(() => {
    sockets.length = 0;
    vi.stubEnv("GEMINI_API_KEY", "fixture-secret");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ name: "one-use-token" })),
    );
    vi.stubGlobal("WebSocket", FakeSocket);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("keeps all dialogue words while allowing silent A/B turn markers", () => {
    const source =
      "A: Hast du Zeit? — Vaktin var mı? B: Ja, gern. — Evet, memnuniyetle.";
    const spoken =
      "Hast du Zeit? — Vaktin var mı? Ja, gern. — Evet, memnuniyetle.";
    expect(sameLessonWords(source, source)).toBe(true);
    expect(sameLessonWords(source, spoken)).toBe(true);
    expect(sameLessonWords(source, spoken.replace("Zeit", ""))).toBe(false);
    expect(sameLessonWords(source, spoken.replace("Vaktin", "Vaktiniz"))).toBe(
      false,
    );
    expect(
      sameLessonWords(
        "Vitamin A: göz sağlığı. Grup B: sınıf.",
        "Vitamin göz sağlığı. Grup sınıf.",
      ),
    ).toBe(false);
    expect(sameLessonWords("A: Bu bir harftir.", "Bu bir harftir.")).toBe(
      false,
    );
  });

  it("accepts the complete spoken dialogue without regenerating its silent turn labels", async () => {
    const source =
      "A: Hast du Zeit? — Vaktin var mı? B: Ja, gern. — Evet, memnuniyetle.";
    const spoken =
      "Hast du Zeit? — Vaktin var mı? Ja, gern. — Evet, memnuniyetle.";
    const pcm = Buffer.alloc(180000, 1);
    const result = narrateWithGeminiLive(source);
    const socket = await ready();
    socket.emit({
      serverContent: {
        outputTranscription: { text: spoken },
        modelTurn: {
          parts: [
            {
              inlineData: {
                mimeType: "audio/pcm;rate=24000",
                data: pcm.toString("base64"),
              },
            },
          ],
        },
        turnComplete: true,
      },
    });
    expect((await result).subarray(44)).toEqual(pcm);
    expect(sockets).toHaveLength(1);
  });

  it("recognizes glued transcript words without accepting omitted words or changing German spelling", () => {
    const source = "İkisinde de warten fiilinin edatı auf’tur.";
    expect(
      sameLessonWords(source, "İkisindede wartenfiilinin edatıauf’tur."),
    ).toBe(true);
    expect(
      sameLessonWords(source, "İkisinde wartenfiilinin edatıauf’tur."),
    ).toBe(false);
    expect(
      sameLessonWords(source, "İkisindede wartenfiilinin edatıan’tur."),
    ).toBe(false);
    expect(
      sameLessonWords(source, "Wartenfiilinin İkisindede edatıauf’tur."),
    ).toBe(false);
    expect(sameLessonWords("Das Öl ist heiß.", "DasOl istheiß.")).toBe(false);
    expect(
      sameLessonWords(
        "Das Druckerzeugnis ist neu.",
        "Das Druck Erzeugnis ist neu.",
      ),
    ).toBe(false);
  });

  it("uses a one-use token on the socket and returns only a completed, acknowledged tool result", async () => {
    const complete = vi.fn();
    const pending = requestGeminiLiveTool(basic).then(complete);
    const ws = await ready();
    expect(ws.url.searchParams.get("access_token")).toBe("one-use-token");
    expect(ws.url.searchParams.has("key")).toBe(false);
    expect(ws.sent[0]).toMatchObject({
      setup: {
        model: `models/${GEMINI_LIVE}`,
        generationConfig: { responseModalities: ["AUDIO"] },
      },
    });
    expect(ws.sent[1]).toEqual({
      clientContent: {
        turns: [{ role: "user", parts: [{ text: "question" }] }],
        turnComplete: true,
      },
    });
    ws.emit(toolCall({ text: "A complete response." }));
    await Promise.resolve();
    expect(complete).not.toHaveBeenCalled();
    expect(ws.sent[2]).toMatchObject({
      toolResponse: {
        functionResponses: [
          { id: "call-1", name: "answer", response: { accepted: true } },
        ],
      },
    });
    ws.emit({ serverContent: { generationComplete: true } });
    await Promise.resolve();
    expect(complete).not.toHaveBeenCalled();
    ws.emit({ serverContent: { turnComplete: true } });
    await pending;
    expect(complete).toHaveBeenCalledWith({ text: "A complete response." });
    expect(ws.closed).toBe(true);
  });

  it("finishes a terminal data answer after generation even when audio turn closure never arrives", async () => {
    const complete = vi.fn();
    const pending = requestGeminiLiveTool({
      ...basic,
      tool: { ...tool, terminal: true },
    }).then(complete);
    const ws = await ready();
    ws.emit(toolCall({ text: "Complete written answer." }));
    await Promise.resolve();
    expect(complete).not.toHaveBeenCalled();
    ws.emit({
      serverContent: {
        generationComplete: true,
        interactionStatus: "IN_PROGRESS",
      },
    });
    await Promise.resolve();
    expect(complete).not.toHaveBeenCalled();
    ws.emit({ serverContent: { generationComplete: true } });
    await pending;
    expect(complete).toHaveBeenCalledWith({ text: "Complete written answer." });
    expect(ws.closed).toBe(true);
  });

  it("does not treat audio completion without a validated data call as a terminal answer", async () => {
    const complete = vi.fn();
    const pending = requestGeminiLiveTool({
      ...basic,
      tool: { ...tool, terminal: true },
    }).then(complete);
    const ws = await ready();
    ws.emit({ serverContent: { generationComplete: true } });
    await Promise.resolve();
    expect(complete).not.toHaveBeenCalled();
    ws.emit(toolCall({ text: "Validated later." }));
    await Promise.resolve();
    expect(complete).not.toHaveBeenCalled();
    ws.emit({ serverContent: { turnComplete: true } });
    await pending;
    expect(complete).toHaveBeenCalledWith({ text: "Validated later." });
  });

  it("rejects cancellation in the same frame as a terminal data call", async () => {
    const pending = expect(
      requestGeminiLiveTool({
        ...basic,
        tool: { ...tool, terminal: true },
      }),
    ).rejects.toMatchObject({ code: "LIVE_INTERRUPTED" });
    const ws = await ready();
    ws.emit({
      ...toolCall({ text: "Cancelled answer." }),
      toolCallCancellation: { ids: ["call-1"] },
      serverContent: { generationComplete: true },
    });
    await pending;
    expect(ws.closed).toBe(true);
  });

  it("uses the fixed Live model and waits for a final turn after an interim event", async () => {
    const complete = vi.fn();
    const pending = requestGeminiLiveTool(basic).then(complete);
    const ws = await ready();
    expect(ws.sent[0]).toMatchObject({
      setup: {
        model: `models/${GEMINI_LIVE}`,
        tools: [
          {
            functionDeclarations: [{ name: "answer", behavior: "BLOCKING" }],
          },
        ],
      },
    });
    ws.emit({
      serverContent: { turnComplete: true, interactionStatus: "IN_PROGRESS" },
    });
    ws.emit(toolCall({ text: "Resolved answer." }));
    await Promise.resolve();
    expect(complete).not.toHaveBeenCalled();
    expect(ws.sent[2]).toMatchObject({
      toolResponse: {
        functionResponses: [{ id: "call-1", response: { accepted: true } }],
      },
    });
    ws.emit({
      serverContent: { turnComplete: true, interactionStatus: "IDLE" },
    });
    await pending;
    expect(complete).toHaveBeenCalledWith({ text: "Resolved answer." });
  });

  it.each([
    ["unknown tool", toolCall({ text: "x" }, "write_mastery")],
    ["unexpected scoring field", toolCall({ text: "x", score: 100 })],
    [
      "a private control marker inside a valid tool argument",
      toolCall({ text: "Normal <ctrl94>thought synthetic <ctrl95> sentence." }),
    ],
    [
      "multiple calls without one validated result",
      {
        toolCall: {
          functionCalls: [
            { name: "answer", id: "first", args: { text: "A" } },
            { name: "answer", id: "second", args: { text: "B" } },
          ],
        },
      },
    ],
  ])("rejects %s without returning an answer", async (_label, payload) => {
    const result = expect(requestGeminiLiveTool(basic)).rejects.toMatchObject({
      code: "LIVE_RESULT_INVALID",
    });
    const ws = await ready();
    ws.emit(payload);
    await result;
    expect(ws.closed).toBe(true);
  });

  it("drops a tool result if the provider cancels it before completion", async () => {
    const result = expect(requestGeminiLiveTool(basic)).rejects.toMatchObject({
      code: "LIVE_INTERRUPTED",
    });
    const ws = await ready();
    ws.emit(toolCall({ text: "A candidate" }));
    ws.emit({ toolCallCancellation: { ids: ["call-1"] } });
    await result;
  });

  it("closes the socket on caller cancellation", async () => {
    const controller = new AbortController();
    const result = expect(
      requestGeminiLiveTool({ ...basic, signal: controller.signal }),
    ).rejects.toMatchObject({ code: "LIVE_ABORTED" });
    const ws = await ready();
    controller.abort();
    await result;
    expect(ws.closed).toBe(true);
  });

  it("handles empty transcription updates and returns PCM WAV only after the words match", async () => {
    const result = readWithGeminiLive("Guten Morgen!", "de-DE");
    const ws = await ready();
    const data = Buffer.from([1, 0, 5, 0]).toString("base64");
    ws.emit({
      serverContent: {
        outputTranscription: { text: "Guten " },
        modelTurn: {
          parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data } }],
        },
      },
    });
    ws.emit({ serverContent: { outputTranscription: {} } });
    ws.emit({
      serverContent: {
        outputTranscription: { text: "Morgen." },
        turnComplete: true,
      },
    });
    const bytes = await result;
    expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
    expect(bytes.readUInt32LE(24)).toBe(24000);
    expect(bytes.subarray(44)).toEqual(Buffer.from([1, 0, 5, 0]));
  });

  it("rejects two divergent readings and never returns their audio", async () => {
    const result = expect(
      readWithGeminiLive("Guten Morgen", "de-DE"),
    ).rejects.toMatchObject({ code: "LIVE_AUDIO_MISMATCH" });
    const incorrectReading = {
      serverContent: {
        outputTranscription: { text: "Natürlich. Guten Morgen." },
        modelTurn: {
          parts: [
            {
              inlineData: {
                mimeType: "audio/pcm;rate=24000",
                data: "AQABAA==",
              },
            },
          ],
        },
        turnComplete: true,
      },
    };
    (await ready()).emit(incorrectReading);
    const retry = await ready(2);
    expect(sockets[0]?.closed).toBe(true);
    expect(retry.sent[1]).toEqual({
      realtimeInput: { text: JSON.stringify({ text: "Guten Morgen" }) },
    });
    retry.emit(incorrectReading);
    await result;
  });

  it("uses a fresh audio-only verification when a short clip has no provider transcript", async () => {
    const result = pronounceWithGeminiLive("Günaydın.", "tr-TR");
    const pcm = Buffer.from([42, 0, 12, 0]);
    (await ready()).emit({
      serverContent: {
        modelTurn: {
          parts: [
            {
              inlineData: {
                mimeType: "audio/pcm;rate=24000",
                data: pcm.toString("base64"),
              },
            },
          ],
        },
        generationComplete: true,
      },
    });
    const verifier = await ready(2);
    expect(verifier.sent[0]).toMatchObject({
      setup: {
        model: `models/${GEMINI_LIVE}`,
        realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
      },
    });
    expect(verifier.sent[1]).toEqual({ realtimeInput: { activityStart: {} } });
    expect(verifier.sent[2]).toMatchObject({
      realtimeInput: {
        audio: {
          mimeType: "audio/pcm;rate=24000",
          data: Buffer.concat([
            Buffer.alloc(12000),
            pcm,
            Buffer.alloc(16000),
          ]).toString("base64"),
        },
      },
    });
    expect(verifier.sent[3]).toEqual({ realtimeInput: { activityEnd: {} } });
    expect(JSON.stringify(verifier.sent)).not.toContain("Günaydın");
    verifier.emit(toolCall({ transcript: "Günaydın" }, "submit_transcript"));
    verifier.emit({ serverContent: { turnComplete: true } });
    expect((await result).subarray(44)).toEqual(pcm);
  });

  it("discards a short clip when audio-only verification hears different words", async () => {
    const failure = expect(
      pronounceWithGeminiLive("Tisch", "de-DE"),
    ).rejects.toMatchObject({
      code: "LIVE_AUDIO_MISMATCH",
    });
    for (const attempt of [1, 3]) {
      (await ready(attempt)).emit({
        serverContent: {
          modelTurn: {
            parts: [
              {
                inlineData: {
                  mimeType: "audio/pcm;rate=24000",
                  data: "AQABAA==",
                },
              },
            ],
          },
          turnComplete: true,
        },
      });
      (await ready(attempt + 1)).emit(
        toolCall({ transcript: "Fisch" }, "submit_transcript"),
      );
    }
    await failure;
  });

  it("retries a dropped pronunciation on a new bounded explicit text turn", async () => {
    const result = pronounceWithGeminiLive("Tisch", "de-DE");
    const first = await ready();
    first.onclose?.();
    const retry = await ready(2);
    expect(first.closed).toBe(true);
    expect(retry.sent[1]).toEqual({
      clientContent: {
        turns: [
          {
            role: "user",
            parts: [{ text: JSON.stringify({ text: "Tisch" }) }],
          },
        ],
        turnComplete: true,
      },
    });
    retry.emit({
      serverContent: {
        outputTranscription: { text: "Tisch." },
        modelTurn: {
          parts: [
            {
              inlineData: {
                mimeType: "audio/pcm;rate=24000",
                data: "AQABAA==",
              },
            },
          ],
        },
        generationComplete: true,
      },
    });
    expect((await result).subarray(44)).toEqual(Buffer.from([1, 0, 1, 0]));
  });

  it("replaces an incomplete bilingual reading with a verified complete reading of the same part", async () => {
    const text =
      "Çekimli fiil burada ikinci konumdadır. Heute beginnt der Kurs um neun. Bu örnekte Heute zaman bilgisini ilk sıraya getirir. Nach dem Unterricht trinken wir einen Tee. Dersten sonra bir çay içiyoruz. Her iki örnekte de çekimli fiil aynı konumdadır.";
    const original = Buffer.alloc(240000, 1);
    const complete = Buffer.alloc(288000, 2);
    const result = narrateWithGeminiLive(text);
    const first = await ready();
    expect(first.sent[0]).toMatchObject({
      setup: {
        systemInstruction: { parts: [{ text: LESSON_NARRATION_SYSTEM }] },
        outputAudioTranscription: { languageCodes: ["tr-TR", "de-DE"] },
      },
    });
    const firstTurn = first.sent[1] as {
      clientContent: { turns: { parts: { text: string }[] }[] };
    };
    const payload = JSON.parse(
      firstTurn.clientContent.turns[0]?.parts[0]?.text ?? "{}",
    );
    expect(payload.text).toBe(text);
    expect(payload.germanSpans).toEqual(
      expect.arrayContaining([
        { at: text.indexOf("Heute"), text: "Heute beginnt der Kurs um neun" },
        { at: text.lastIndexOf("Heute"), text: "Heute" },
        {
          at: text.indexOf("Nach dem"),
          text: "Nach dem Unterricht trinken wir einen Tee",
        },
      ]),
    );
    for (const span of payload.germanSpans)
      expect(text.slice(span.at, span.at + span.text.length)).toBe(span.text);
    expect(Object.keys(payload).sort()).toEqual(["germanSpans", "text"]);
    const emitReading = (socket: FakeSocket, words: string, pcm: Buffer) =>
      socket.emit({
        serverContent: {
          outputTranscription: { text: words },
          modelTurn: {
            parts: [
              {
                inlineData: {
                  mimeType: "audio/pcm;rate=24000",
                  data: pcm.toString("base64"),
                },
              },
            ],
          },
          generationComplete: true,
        },
      });
    emitReading(first, "Çekimli fiil burada ikinci konumdadır.", original);
    const retry = await ready(2);
    expect(retry.sent[0]).toMatchObject({
      setup: {
        systemInstruction: { parts: [{ text: LESSON_NARRATION_SYSTEM }] },
      },
    });
    expect(retry.sent[1]).toEqual({
      realtimeInput: { text: JSON.stringify(payload) },
    });
    emitReading(retry, text, complete);
    expect((await result).subarray(44)).toEqual(complete);
  });
});
