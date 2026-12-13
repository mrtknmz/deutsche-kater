import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/validation/http";
import { sourceText, normalizedSourceText } from "@/lib/r19/text";

const mocks = vi.hoisted(() => ({
  getTopic: vi.fn(),
  member: vi.fn(),
  issue: vi.fn(),
  limit: vi.fn(),
}));
vi.mock("@/lib/r19/source", () => ({ readR19Topic: mocks.getTopic }));
vi.mock("@/lib/auth/member", () => ({ getMember: mocks.member }));
vi.mock("@/lib/audio/storage", () => ({ issueAudioPlayback: mocks.issue }));
vi.mock("@/lib/db/actions", () => ({ rateLimit: mocks.limit }));
import { POST } from "@/app/api/r19/audio/route";

const corpus = JSON.parse(readFileSync("content/r19/corpus.json", "utf8"));
const db = { member: "fixture" };
const editionId = "45c52e21-1a5e-5055-b1e5-2d3035261c68";
const lesson = {
  ...corpus.topics[0],
  edition_id: editionId,
  diagrams: corpus.diagrams.filter(
    (d: { topic_id: string }) => d.topic_id === corpus.topics[0].id,
  ),
};
const node = lesson.nodes.find(
  (n: { tree: unknown }) => sourceText(n.tree).length > 50,
);
const snippet = normalizedSourceText(sourceText(node.tree)).slice(0, 80);
const payload = {
  editionId,
  topicCode: "R19-T-001",
  sourceId: node.id,
  text: snippet,
  locale: "de-DE",
};
function request(body: unknown, origin = "https://app.test") {
  return new Request("https://app.test/api/r19/audio", {
    method: "POST",
    headers: { host: "app.test", origin, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
describe("Source-bound R19 audio", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getTopic.mockResolvedValue(lesson);
    mocks.member.mockResolvedValue({ db, userId: "member" });
    mocks.limit.mockResolvedValue(undefined);
    mocks.issue.mockResolvedValue({
      audioUrl: "https://storage.test/signed",
      assetId: "fixture",
    });
  });
  it("resolves a real book selection before asking the existing audio service", async () => {
    const response = await POST(request(payload));
    expect(response.status).toBe(200);
    expect(mocks.limit).toHaveBeenCalledWith("tutor", db);
    expect(mocks.getTopic).toHaveBeenCalledWith(db, payload.topicCode);
    expect(mocks.issue).toHaveBeenCalledWith(
      expect.objectContaining({
        text: snippet,
        locale: "de-DE",
        kind: "tts",
        sourceKey: expect.stringMatching(/^r19_45c52e21-/),
      }),
      expect.any(AbortSignal),
    );
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it("rejects stale editions and text outside the selected source", async () => {
    expect(
      (
        await POST(
          request({
            ...payload,
            editionId: "00000000-0000-4000-8000-000000000000",
          }),
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await POST(
          request({
            ...payload,
            text: "This text is absent from that source.",
          }),
        )
      ).status,
    ).toBe(400);
    expect(
      (await POST(request({ ...payload, sourceId: "r19-t002-n001" }))).status,
    ).toBe(400);
    expect(mocks.issue).not.toHaveBeenCalled();
  });
  it("accepts source diagram captions in either supported voice locale", async () => {
    const diagram = lesson.diagrams[0];
    expect(
      (
        await POST(
          request({
            ...payload,
            sourceId: `diagram:${diagram.anchor}`,
            text: diagram.caption,
            locale: "tr-TR",
          }),
        )
      ).status,
    ).toBe(200);
    expect(mocks.issue).toHaveBeenCalledWith(
      expect.objectContaining({
        text: normalizedSourceText(diagram.caption),
        locale: "tr-TR",
      }),
      expect.any(AbortSignal),
    );
  });
  it("requires membership, origin and a source-shaped request before synthesis", async () => {
    expect((await POST(request(payload, "https://attacker.test"))).status).toBe(
      403,
    );
    expect(
      (await POST(request({ ...payload, userId: "someone-else" }))).status,
    ).toBe(400);
    mocks.member.mockRejectedValue(
      new ApiError(403, "NOT_MEMBER", "Erişim yok."),
    );
    expect((await POST(request(payload))).status).toBe(403);
    expect(mocks.issue).not.toHaveBeenCalled();
  });
});
