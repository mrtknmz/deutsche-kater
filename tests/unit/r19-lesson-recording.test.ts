import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readyLessonRecording } from "@/lib/audio/lesson-recording";
import { lessonRecordingKey } from "@/lib/audio/lesson-recording-key";

const h = vi.hoisted(() => ({
  timeline: vi.fn(),
  admin: vi.fn(),
  head: vi.fn(),
}));
vi.mock("@/lib/audio/ready-timeline", () => ({ readyTimeline: h.timeline }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: h.admin }));
const plan = "4".repeat(64);
const guideSha256 = "5".repeat(64);
const current = lessonRecordingKey(plan, guideSha256);
const proof = { guideSha256, assetId: current.assetId, mp3Bytes: 12000 };

describe("reviewed lesson recording delivery", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal("fetch", h.head);
    vi.stubEnv("DK_RECORDING_SIGNING_KEY", "8".repeat(64));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("does not disclose a staged object before its source is registered", async () => {
    h.timeline.mockReturnValue(null);
    expect(await readyLessonRecording(plan)).toBeNull();
    expect(h.head).not.toHaveBeenCalled();
    expect(h.admin).not.toHaveBeenCalled();
  });

  it("serves the released guided recording at a new private address", async () => {
    h.timeline.mockReturnValue(proof);
    h.head.mockResolvedValue(
      new Response(null, {
        headers: {
          "content-type": "audio/mpeg",
          "x-recording-bytes": "12000",
        },
      }),
    );
    const recording = await readyLessonRecording(plan);
    expect(recording).toMatchObject({ assetId: current.assetId, bytes: 12000 });
    expect(current.assetId).not.toBe(lessonRecordingKey(plan).assetId);
    const url = new URL(recording!.audioUrl);
    expect(url.pathname).toBe(`/r19/${current.assetId}.mp3`);
    expect(url.searchParams.get("sig")).toMatch(/^[a-f0-9]{64}$/u);
    expect(h.admin).not.toHaveBeenCalled();
  });

  it("rejects a wrong-sized object without substituting an older rendition", async () => {
    h.timeline.mockReturnValue(proof);
    h.head.mockResolvedValue(
      new Response(null, {
        headers: {
          "content-type": "audio/mpeg",
          "x-recording-bytes": "12001",
        },
      }),
    );
    await expect(readyLessonRecording(plan)).rejects.toMatchObject({
      status: 503,
      code: "AUDIO_STORAGE_UNAVAILABLE",
    });
    expect(h.admin).not.toHaveBeenCalled();
  });
});
