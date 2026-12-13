import { afterEach, describe, expect, it, vi } from "vitest";
import { requestLessonTrack } from "@/lib/audio/lesson-request";

const key = {
  editionId: "edition",
  topicCode: "R19-T-157",
  planId: "source-bound-plan",
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe("bounded lesson audio recovery", () => {
  it("retries a rejected part once without changing its source identity", async () => {
    vi.useFakeTimers();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          { code: "AUDIO_TEXT_MISMATCH", error: "Tekrar" },
          { status: 422 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json({ audioUrl: "/verified.wav", mimeType: "audio/wav" }),
      );
    vi.stubGlobal("fetch", fetch);
    const retry = vi.fn();
    const result = requestLessonTrack(
      key,
      new AbortController().signal,
      2,
      retry,
    );
    await vi.runAllTimersAsync();
    expect(await result).toEqual({
      audioUrl: "/verified.wav",
      mimeType: "audio/wav",
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls.map((args) => JSON.parse(args[1].body))).toEqual([
      { ...key, part: 2 },
      { ...key, part: 2 },
    ]);
    expect(retry).toHaveBeenCalledOnce();
  });
  it("does not retry a changed source or start a second request after cancellation", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          { code: "MATERIAL_CHANGED", error: "Ders güncellendi." },
          { status: 409 },
        ),
      );
    vi.stubGlobal("fetch", fetch);
    await expect(
      requestLessonTrack(key, new AbortController().signal, 0),
    ).rejects.toThrow("Ders güncellendi.");
    expect(fetch).toHaveBeenCalledOnce();
    const controller = new AbortController();
    fetch.mockResolvedValueOnce(
      Response.json({ code: "AUDIO_TEXT_MISMATCH" }, { status: 422 }),
    );
    await expect(
      requestLessonTrack(key, controller.signal, 0, () => controller.abort()),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
