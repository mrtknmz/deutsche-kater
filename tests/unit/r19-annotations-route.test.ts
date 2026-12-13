import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/validation/http";
const h = vi.hoisted(() => ({ member: vi.fn(), rpc: vi.fn(), rate: vi.fn() }));
vi.mock("@/lib/auth/member", () => ({ getMember: h.member }));
vi.mock("@/lib/db/actions", () => ({ rateLimit: h.rate }));
vi.mock("@/lib/r19/personal", () => ({ getPersonalAnnotations: vi.fn() }));
import { POST } from "@/app/api/r19/annotations/route";
const editionId = "45c52e21-1a5e-5055-b1e5-2d3035261c68";
const body = {
  editionId,
  topicCode: "R19-T-001",
  sourceId: "r19-t001-n001",
  expectedRevision: 0,
  note: "Kendi notum",
};
const request = (input: unknown, origin = "https://app.test") =>
  new Request("https://app.test/api/r19/annotations", {
    method: "POST",
    headers: { host: "app.test", origin, "content-type": "application/json" },
    body: JSON.stringify(input),
  });
beforeEach(() => {
  vi.clearAllMocks();
  h.member.mockResolvedValue({ userId: "member-a", db: { rpc: h.rpc } });
  h.rpc.mockResolvedValue({ data: null, error: null });
});
describe("private personal annotation HTTP boundary", () => {
  it("rejects foreign origins, user assignment and anonymous writes", async () => {
    expect((await POST(request(body, "https://elsewhere.test"))).status).toBe(
      403,
    );
    expect((await POST(request({ ...body, userId: "member-b" }))).status).toBe(
      400,
    );
    h.member.mockRejectedValue(
      new ApiError(401, "LOGIN_REQUIRED", "Oturum aç."),
    );
    expect((await POST(request(body))).status).toBe(401);
    expect(h.rpc).not.toHaveBeenCalled();
  });
  it("passes only the source, revision and own content to the invoker routine", async () => {
    const response = await POST(request(body));
    expect(response.status).toBe(200);
    expect(h.rpc).toHaveBeenCalledWith("r19_save_personal_annotation", {
      p_edition_id: editionId,
      p_topic_code: body.topicCode,
      p_source_id: body.sourceId,
      p_expected_revision: 0,
      p_note_text: body.note,
      p_bookmarked: null,
    });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it("returns a conflict instead of overwriting an outdated note", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "40001" } });
    const response = await POST(request({ ...body, expectedRevision: 1 }));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "ANNOTATION_CHANGED" });
  });
});
