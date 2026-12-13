import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET } from "@/app/api/tutor/history/route";
import { ApiError } from "@/lib/validation/http";

const h = vi.hoisted(() => ({
  edition: "45c52e21-1a5e-5055-b1e5-2d3035261c68",
  member: vi.fn(),
  remove: vi.fn(),
  catalog: vi.fn(),
  list: vi.fn(),
  conversation: vi.fn(),
}));
vi.mock("@/lib/r19/source", () => ({
  R19_EDITION_ID: h.edition,
  getR19Catalog: h.catalog,
}));
vi.mock("@/lib/r19/tutor-history", () => ({
  getTutorConversation: h.conversation,
  getTutorHistoryPage: h.list,
}));
vi.mock("@/lib/auth/member", () => ({ getMember: h.member }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: h.remove,
  }),
}));

function request(body: object, origin = "https://test.example") {
  return new Request("https://test.example/api/tutor/history", {
    method: "DELETE",
    headers: {
      origin,
      host: "test.example",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("private tutor history deletion", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    h.member.mockResolvedValue({ userId: "member-a" });
    h.remove.mockResolvedValue({ data: 2, error: null });
  });
  it("scopes deletion to the authenticated member and active source", async () => {
    const result = await DELETE(
      request({ editionId: h.edition, confirm: true }),
    );
    expect(await result.json()).toEqual({ cleared: true });
    expect(h.remove).toHaveBeenCalledWith("r19_delete_tutor_history", {
      p_user_id: "member-a",
      p_edition_id: h.edition,
      p_thread_id: null,
    });
  });
  it("selects only an authenticated member's requested thread, and reports an absent thread", async () => {
    const id = "abcdef01-1000-4000-8000-0123456789ab";
    expect(
      (
        await DELETE(
          request({ editionId: h.edition, confirm: true, threadId: id }),
        )
      ).status,
    ).toBe(200);
    expect(h.remove).toHaveBeenLastCalledWith("r19_delete_tutor_history", {
      p_user_id: "member-a",
      p_edition_id: h.edition,
      p_thread_id: id,
    });
    h.remove.mockResolvedValue({ data: 0, error: null });
    expect(
      (
        await DELETE(
          request({ editionId: h.edition, confirm: true, threadId: id }),
        )
      ).status,
    ).toBe(404);
  });
  it("rejects cross-origin, implicit confirmation, user selection and anonymous use", async () => {
    const body = { editionId: h.edition, confirm: true };
    expect((await DELETE(request(body, "https://other.example"))).status).toBe(
      403,
    );
    expect((await DELETE(request({ editionId: h.edition }))).status).toBe(400);
    expect(
      (await DELETE(request({ ...body, userId: "member-b" }))).status,
    ).toBe(400);
    h.member.mockRejectedValue(
      new ApiError(401, "LOGIN_REQUIRED", "Oturum aç."),
    );
    expect((await DELETE(request(body))).status).toBe(401);
    expect(h.remove).not.toHaveBeenCalled();
  });
});

describe("private tutor history access", () => {
  const thread = "abcdef01-1000-4000-8000-0123456789ab";
  const catalog = { edition_id: h.edition, topics: [{ code: "R19-T-007" }] };
  const get = (query: string) =>
    GET(new Request("https://test.example/api/tutor/history" + query));
  beforeEach(() => {
    vi.resetAllMocks();
    h.member.mockResolvedValue({ userId: "member-a" });
    h.catalog.mockResolvedValue(catalog);
    h.list.mockResolvedValue({ entries: [], hasMore: false });
    h.conversation.mockResolvedValue(null);
  });
  it("returns private uncached history and accepts a topic plus page", async () => {
    const result = await get("?topic=R19-T-007&page=2");
    expect(result.status).toBe(200);
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    expect(h.list).toHaveBeenCalledWith(catalog, "R19-T-007", 2, undefined);
    expect(h.remove).not.toHaveBeenCalled();
  });
  it("passes literal search separately and disallows a search inside a selected conversation", async () => {
    expect((await get("?q=fiil%20s%C4%B1ras%C4%B1&page=1")).status).toBe(200);
    expect(h.list).toHaveBeenCalledWith(catalog, undefined, 1, "fiil sırası");
    expect((await get(`?thread=${thread}&q=private`)).status).toBe(400);
  });
  it("cannot disclose an unavailable thread or accept an unbound cursor", async () => {
    expect((await get(`?thread=${thread}&before=42`)).status).toBe(404);
    expect(h.conversation).toHaveBeenCalledWith(catalog, {
      threadId: thread,
      before: 42,
    });
    expect((await get("?before=42")).status).toBe(400);
    expect((await get(`?thread=${thread}&topic=R19-T-007`)).status).toBe(400);
    h.member.mockRejectedValue(
      new ApiError(401, "LOGIN_REQUIRED", "Oturum aç."),
    );
    expect((await get(`?thread=${thread}`)).status).toBe(401);
    expect(h.conversation).toHaveBeenCalledTimes(1);
  });
});
