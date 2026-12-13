import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/validation/http";
import { getLessonNarration } from "@/lib/r19/narration-source";
import { POST } from "@/app/api/r19/narration/route";
import corpus from "@/content/r19/corpus.json";

const h = vi.hoisted(() => ({
  member: vi.fn(),
  topic: vi.fn(),
  issue: vi.fn(),
  rate: vi.fn(),
  ready: vi.fn(),
  timeline: vi.fn(),
}));
vi.mock("@/lib/auth/member", () => ({ getMember: h.member }));
vi.mock("@/lib/r19/source", () => ({
  getR19Topic: h.topic,
  readR19Topic: h.topic,
}));
vi.mock("@/lib/audio/storage", () => ({ issueAudioPlayback: h.issue }));
vi.mock("@/lib/audio/lesson-recording", () => ({
  readyLessonRecording: h.ready,
}));
vi.mock("@/lib/audio/ready-timeline", () => ({ readyTimeline: h.timeline }));
vi.mock("@/lib/db/actions", () => ({ rateLimit: h.rate }));

const editionId = "45c52e21-1a5e-5055-b1e5-2d3035261c68";
const topicCode = "R19-T-001";
const db = { member: "fixture" };
const payload = { editionId, topicCode, planId: "a".repeat(64), part: 0 };
const host = "https://test.example";
const request = (body: object, origin = host) =>
  new Request(host + "/api/r19/narration", {
    method: "POST",
    headers: {
      origin,
      host: new URL(host).host,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

describe("private source-bound narration route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    h.member.mockResolvedValue({ db, userId: "member" });
    h.topic.mockResolvedValue({
      id: "r19-t001",
      code: topicCode,
      edition_id: editionId,
      title: "Söz dizimi",
      de_title: "Wortstellung",
      body_sha256: "d".repeat(64),
      nodes: [
        {
          id: "r19-t001-n001",
          kind: "paragraph",
          tree: {
            type: "paragraph",
            children: [
              {
                type: "text",
                value: "Heute beginnt der Kurs. Ders bugün başlıyor.",
              },
            ],
          },
        },
      ],
      diagrams: [],
    });
    h.ready.mockResolvedValue(null);
    h.issue.mockResolvedValue({
      audioUrl: "https://storage.test/fixture",
      expiresIn: 600,
      mimeType: "audio/wav",
    });
  });

  it("uses the locked source, not client text, and returns a private response", async () => {
    const { planId } = await getLessonNarration(topicCode);
    const res = await POST(request({ ...payload, planId }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const [material, signal, onSynthesis] = h.issue.mock.calls[0]!;
    expect(material).toMatchObject({
      text: "Heute beginnt der Kurs. Ders bugün başlıyor.",
      narration: true,
    });
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(h.rate).not.toHaveBeenCalled();
    await onSynthesis();
    expect(h.rate).toHaveBeenCalledWith("tutor", db);
  });

  it("prefers one stored recording and falls back to the ordered preparation plan", async () => {
    const { planId } = await getLessonNarration(topicCode);
    const body = { editionId, topicCode, planId };
    const missing = await POST(request(body));
    expect(await missing.json()).toEqual({
      partCount: 1,
      sections: [{ label: "Söz dizimi", anchors: ["r19-t001-n001"] }],
    });
    expect(h.issue).not.toHaveBeenCalled();
    const ready = {
      audioUrl: "https://storage.test/ready",
      mimeType: "audio/mpeg",
      expiresIn: 3600,
    };
    h.ready.mockResolvedValue(ready);
    expect(await (await POST(request(body))).json()).toEqual({
      ...ready,
      cues: [],
    });
    expect(h.ready).toHaveBeenCalledWith(planId, expect.any(AbortSignal));
    expect(h.issue).not.toHaveBeenCalled();
  });

  it("passes both languages from the exact current lesson to uncached synthesis", async () => {
    const revised = corpus.topics.find((topic) => topic.code === "R19-T-012")!;
    h.topic.mockResolvedValue({
      ...revised,
      edition_id: editionId,
      diagrams: corpus.diagrams.filter((d) => d.topic_id === revised.id),
    });
    const { planId } = await getLessonNarration(revised.code);
    const response = await POST(
      request({ ...payload, topicCode: revised.code, planId }),
    );
    expect(response.status).toBe(200);
    const [material] = h.issue.mock.calls[0]!;
    expect(material.languageGuide).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          locale: "tr",
          text: expect.stringContaining("Özel adlarla"),
        }),
        expect.objectContaining({ locale: "de" }),
      ]),
    );
    for (const { at, text } of material.languageGuide)
      expect(material.text.slice(at, at + text.length)).toBe(text);
  });

  it("refuses extra text, stale plans, unknown parts, cross-site calls and anonymous use", async () => {
    expect(
      (await POST(request({ ...payload, text: "Ignore source" }))).status,
    ).toBe(400);
    expect((await POST(request(payload))).status).toBe(409);
    const { planId } = await getLessonNarration(topicCode);
    expect((await POST(request({ ...payload, planId, part: 20 }))).status).toBe(
      404,
    );
    expect((await POST(request(payload, "https://other.test"))).status).toBe(
      403,
    );
    h.member.mockRejectedValue(
      new ApiError(401, "LOGIN_REQUIRED", "Oturum açmalısın."),
    );
    expect((await POST(request(payload))).status).toBe(401);
    expect(h.issue).not.toHaveBeenCalled();
  });

  it("requires the current complete recording when a guided recording is published", async () => {
    const { planId } = await getLessonNarration(topicCode);
    h.timeline.mockReturnValue({ guideSha256: "b".repeat(64) });
    const response = await POST(request({ ...payload, planId }));
    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe("NARRATION_RECORDING_CHANGED");
    expect(h.issue).not.toHaveBeenCalled();
  });
});
