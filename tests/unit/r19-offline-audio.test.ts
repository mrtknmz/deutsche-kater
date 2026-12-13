import { describe, expect, it, vi, beforeEach } from "vitest";
import { GET } from "@/app/api/r19/offline/audio/route";
import { offlinePartBytes } from "@/lib/audio/offline-recording-range";

const h = vi.hoisted(() => ({
  auth: vi.fn(),
  plan: vi.fn(),
  audio: vi.fn(),
  timeline: vi.fn(),
}));
vi.mock("@/lib/auth/member", () => ({ getMember: h.auth }));
vi.mock("@/lib/r19/narration-source", () => ({ readLessonNarration: h.plan }));
vi.mock("@/lib/audio/lesson-recording", () => ({
  readyLessonRecording: h.audio,
}));
vi.mock("@/lib/audio/ready-timeline", () => ({ readyTimeline: h.timeline }));
const assetId = "c".repeat(64),
  planId = "e".repeat(64),
  mp3Bytes = 5_000_000;
const signed = "https://storage.test/object.mp3";
function request(range?: string, asset = assetId) {
  return new Request(
    `https://de.test/api/r19/offline/audio?topic=R19-T-012&plan=${planId}&asset=${asset}`,
    {
      headers: range ? { range } : {},
    },
  );
}
describe("bounded private offline audio downloads", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    h.auth.mockResolvedValue({ db: {} });
    h.plan.mockResolvedValue({ planId });
    h.audio.mockResolvedValue({ audioUrl: signed, assetId, bytes: mp3Bytes });
    h.timeline.mockReturnValue({
      mp3Bytes,
      assetId,
      guideSha256: "b".repeat(64),
    });
  });
  it("downloads the requested section of a recording beyond Vercel's body limit", async () => {
    const from = 2 * offlinePartBytes;
    const range = `bytes=${from}-${mp3Bytes - 1}`;
    const contentRange = `bytes ${from}-${mp3Bytes - 1}/${mp3Bytes}`;
    const size = mp3Bytes - from;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(size), {
        status: 206,
        headers: {
          "content-range": contentRange,
          "content-type": "audio/mpeg",
          "content-length": String(size),
        },
      }),
    );
    const response = await GET(request(range));
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe(contentRange);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect((await response.arrayBuffer()).byteLength).toBe(size);
    expect(fetchMock).toHaveBeenCalledWith(
      signed,
      expect.objectContaining({ headers: { Range: range } }),
    );
  });
  it("refuses large whole files, excessive ranges, stale assets and incorrect object responses", async () => {
    expect((await GET(request())).status).toBe(409);
    expect((await GET(request(`bytes=0-${offlinePartBytes}`))).status).toBe(
      416,
    );
    expect((await GET(request("bytes=0-20", "f".repeat(64)))).status).toBe(409);
    expect(h.audio).not.toHaveBeenCalled();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(21), {
        status: 206,
        headers: {
          "content-range": `bytes 1-21/${mp3Bytes}`,
          "content-type": "audio/mpeg",
          "content-length": "21",
        },
      }),
    );
    expect((await GET(request("bytes=0-20"))).status).toBe(503);
  });
});
