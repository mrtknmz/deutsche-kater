import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/validation/http";
import {
  searchHref,
  groupSearchHits,
  type SearchHit,
} from "@/lib/r19/unified-search-types";
const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  book: vi.fn(),
  bookPage: vi.fn(),
  member: vi.fn(),
}));
vi.mock("@/lib/auth/member", () => ({ getMember: h.member }));
vi.mock("@/lib/r19/source", () => ({
  R19_EDITION_ID: "edition",
  searchR19: h.book,
  searchR19BookPage: h.bookPage,
  materialResult: (
    r: { data: unknown; error: unknown },
    schema: { parse: (x: unknown) => unknown },
  ) => {
    if (r.error) throw Error("db failed");
    return schema.parse(r.data);
  },
}));
import { personalSearchHit, unifiedSearch } from "@/lib/r19/unified-search";
const note = {
  kind: "note" as const,
  record_key: "note-key",
  title: "Kaynak ders",
  excerpt: "Kendi notum",
  topic_code: "R19-T-001",
  source_id: "r19-t001-n001",
  message_id: null,
  has_note: true,
  bookmarked: true,
  updated_at: "2026-11-07",
};
beforeEach(() => {
  vi.resetAllMocks();
  h.member.mockResolvedValue({ db: { rpc: h.rpc } });
  h.rpc.mockResolvedValue({ data: [note], error: null });
  h.book.mockResolvedValue([
    {
      topic_code: "R19-T-001",
      fragment: "r19-t001-n001",
      topic_title: "V2",
      excerpt: "Çekimli fiil",
    },
  ]);
  h.bookPage.mockResolvedValue({ hits: [], hasMore: false });
});
describe("unified search boundaries and navigation", () => {
  it("groups passages by lesson identity without dropping anchors or merging same-title lessons and private records", () => {
    const hit = (
      key: string,
      href: string,
      kind: SearchHit["kind"] = "book",
    ): SearchHit => ({ key, href, kind, title: "Aynı başlık", excerpt: key });
    const a = hit("a", "/learn/R19-T-001#r19-t001-n001"),
      b = hit("b", "/learn/R19-T-002#r19-t002-n001"),
      c = hit("c", "/learn/R19-T-001#r19-t001-n003"),
      n = hit("note", "/learn/R19-T-001?note=r19-t001-n001", "note");
    const hits = [a, b, c, n],
      before = structuredClone(hits),
      groups = groupSearchHits(hits);
    expect(groups.map((g) => g.hits.map((h) => h.key))).toEqual([
      ["a", "c"],
      ["b"],
      ["note"],
    ]);
    expect(groups[0]!.href).toBe("/learn/R19-T-001");
    expect(groups.flatMap((g) => g.hits).map((h) => h.href)).toEqual([
      a.href,
      c.href,
      b.href,
      n.href,
    ]);
    expect(hits).toEqual(before);
    expect(groupSearchHits([n, n])).toHaveLength(2);
    expect(groupSearchHits([])).toEqual([]);
  });
  it("queries under the member client, bounds each page and balances quick results without loading the user's lifetime corpus", async () => {
    const data = await unifiedSearch("fiil", "all", 1, true);
    expect(h.rpc).toHaveBeenCalledWith("r19_search_personal", {
      p_edition_id: "edition",
      p_query: "fiil",
      p_kind: "all",
      p_limit: 10,
      p_offset: 0,
    });
    expect(data.hits.map((h) => h.kind)).toEqual(["book", "note"]);
    await unifiedSearch("fiil", "note", 3);
    expect(h.rpc.mock.calls.at(-1)![1].p_offset).toBe(40);
  });
  it("keeps private results out of a book-only request and rejects oversized queries before a search", async () => {
    await unifiedSearch("fiil", "book");
    expect(h.rpc).not.toHaveBeenCalled();
    await expect(unifiedSearch("x".repeat(101))).rejects.toThrow();
    expect(h.rpc).not.toHaveBeenCalled();
  });
  it("navigates complete lesson result pages with the member while keeping quick search separate", async () => {
    const member = await h.member();
    const entry = {
      topic_code: "R19-T-045",
      topic_title: "Wegbeschreibung",
      fragment: "r19-t045-n006",
      excerpt: "Dativ",
    };
    h.bookPage
      .mockResolvedValueOnce({ hits: [entry], hasMore: true })
      .mockResolvedValueOnce({
        hits: [
          { ...entry, topic_code: "R19-T-129", fragment: "r19-t129-n001" },
        ],
        hasMore: false,
      });
    const a = await unifiedSearch(" Dativ ", "book", 1, false, member);
    const b = await unifiedSearch("Dativ", "book", 2, false, member);
    expect(a).toMatchObject({
      page: 1,
      hasMore: true,
      hits: [{ href: "/learn/R19-T-045#r19-t045-n006" }],
    });
    expect(b).toMatchObject({
      page: 2,
      hasMore: false,
      hits: [{ href: "/learn/R19-T-129#r19-t129-n001" }],
    });
    expect(h.bookPage.mock.calls).toEqual([
      ["Dativ", 1, member],
      ["Dativ", 2, member],
    ]);
    await unifiedSearch("Dativ", "book", 1, true, member);
    expect(h.book).toHaveBeenCalledExactlyOnceWith("Dativ", member);
    expect(h.rpc).not.toHaveBeenCalled();
  });
  it("opens a note editor at its own source, a bookmark at its source, and an old matching conversation turn", () => {
    expect(personalSearchHit(note).href).toBe(
      "/learn/R19-T-001?note=r19-t001-n001#r19-t001-n001",
    );
    expect(personalSearchHit({ ...note, has_note: false }).href).toBe(
      "/learn/R19-T-001#r19-t001-n001",
    );
    expect(
      personalSearchHit({
        ...note,
        kind: "conversation",
        record_key: "thread",
        source_id: "",
        message_id: 42,
      }).href,
    ).toBe("/tutor?thread=thread&before=43");
    expect(searchHref("%_ & ü", "word", 2)).toBe(
      "/search?q=%25_+%26+%C3%BC&kind=word&page=2",
    );
  });
  it("does not turn a database failure into a false no-results response", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "unavailable" } });
    await expect(unifiedSearch("fiil")).rejects.toThrow("db failed");
  });
  it("keeps the available search group and marks the one that timed out", async () => {
    const failure = new ApiError(503, "DATABASE_UNAVAILABLE", "Unavailable");
    h.rpc.mockRejectedValueOnce(failure);
    const books = await unifiedSearch("fiil", "all", 1, true);
    expect(books.unavailable).toBe("personal");
    expect(books.hits.map((x) => x.kind)).toEqual(["book"]);
    h.book.mockRejectedValueOnce(failure);
    const notes = await unifiedSearch("fiil");
    expect(notes.unavailable).toBe("book");
    expect(notes.hits.map((x) => x.kind)).toEqual(["note"]);
  });
  it("reports total outages and does not mask authorization or a specific filter failure", async () => {
    const failure = new ApiError(503, "DATABASE_UNAVAILABLE", "Unavailable");
    h.book.mockRejectedValueOnce(failure);
    h.rpc.mockRejectedValueOnce(failure);
    await expect(unifiedSearch("fiil")).rejects.toBe(failure);
    h.rpc.mockRejectedValueOnce(failure);
    await expect(unifiedSearch("fiil", "note")).rejects.toBe(failure);
    const denied = new ApiError(403, "ACCESS_DENIED", "Denied");
    h.rpc.mockRejectedValueOnce(denied);
    await expect(unifiedSearch("fiil")).rejects.toBe(denied);
  });
});
