import "server-only";
import { z } from "zod";
import { getMember, type AuthenticatedMember } from "@/lib/auth/member";
import { ApiError } from "@/lib/validation/http";
import {
  materialResult,
  R19_EDITION_ID,
  searchR19,
  searchR19BookPage,
} from "./source";
import { r19NodeId, r19TopicCode } from "./types";
import {
  type SearchKind,
  type SearchHit,
  type SearchPayload,
} from "./unified-search-types";
const row = z.object({
  kind: z.enum(["note", "word", "conversation"]),
  record_key: z.string(),
  title: z.string(),
  excerpt: z.string(),
  topic_code: r19TopicCode.nullable(),
  source_id: z.union([r19NodeId, z.literal("")]),
  message_id: z.number().int().positive().nullable(),
  has_note: z.boolean(),
  bookmarked: z.boolean(),
  updated_at: z.string(),
});
export function personalSearchHit(r: z.infer<typeof row>): SearchHit {
  const topic = r.topic_code,
    anchor = r.source_id ? "#" + r.source_id : "";
  return {
    kind: r.kind,
    key: r.kind + ":" + r.record_key,
    title: r.title,
    excerpt: r.excerpt,
    hasNote: r.has_note,
    bookmarked: r.bookmarked,
    href:
      r.kind === "word"
        ? "/words?key=" + encodeURIComponent(r.record_key)
        : r.kind === "conversation"
          ? "/tutor?thread=" +
            encodeURIComponent(r.record_key) +
            (r.message_id ? "&before=" + (r.message_id + 1) : "")
          : "/learn/" +
            topic +
            (r.has_note ? "?note=" + encodeURIComponent(r.source_id) : "") +
            anchor,
  };
}
export async function unifiedSearch(
  query: string,
  kind: SearchKind = "all",
  page = 1,
  quick = false,
  member?: AuthenticatedMember,
): Promise<SearchPayload> {
  const verified = member ?? (await getMember());
  const { db } = verified;
  const needle = z.string().trim().min(2).max(100).parse(query);
  const bookHit = (
    hit: Awaited<ReturnType<typeof searchR19>>[number],
  ): SearchHit => ({
    kind: "book",
    key: "book:" + hit.topic_code + ":" + hit.fragment,
    title: hit.topic_title,
    excerpt: hit.excerpt,
    href: "/learn/" + hit.topic_code + "#" + hit.fragment,
  });
  if (kind === "book" && !quick) {
    const { hits, hasMore } = await searchR19BookPage(needle, page, verified);
    return { hits: hits.map(bookHit), hasMore, query: needle, kind, page };
  }
  const size = quick ? 9 : kind === "all" ? 24 : 20;
  const [bookResult, personalResult] = await Promise.allSettled([
    kind === "all" || kind === "book"
      ? searchR19(needle, verified)
      : Promise.resolve([]),
    kind === "book"
      ? Promise.resolve([])
      : db
          .rpc("r19_search_personal", {
            p_edition_id: R19_EDITION_ID,
            p_query: needle,
            p_kind: kind,
            p_limit: size + 1,
            p_offset: (page - 1) * size,
          })
          .then((result) => materialResult(result, z.array(row))),
  ]);
  // A temporary outage in one search group need not hide the other group's
  // results. Do not treat an authorization, integrity or total failure as empty.
  let unavailable: SearchPayload["unavailable"];
  if (bookResult.status === "rejected") {
    if (
      kind !== "all" ||
      personalResult.status === "rejected" ||
      !temporarySearchFailure(bookResult.reason)
    )
      throw bookResult.reason;
    unavailable = "book";
  }
  if (personalResult.status === "rejected") {
    if (kind !== "all" || !temporarySearchFailure(personalResult.reason))
      throw personalResult.reason;
    unavailable = "personal";
  }
  const book = bookResult.status === "fulfilled" ? bookResult.value : [];
  const personal =
    personalResult.status === "fulfilled" ? personalResult.value : [];
  const bookHits = book.slice(0, quick ? 6 : 20).map(bookHit);
  return {
    hits: [...bookHits, ...personal.slice(0, size).map(personalSearchHit)],
    hasMore: personal.length > size,
    query: needle,
    kind,
    page,
    ...(unavailable && { unavailable }),
  };
}

function temporarySearchFailure(error: unknown) {
  return (
    error instanceof ApiError &&
    error.status === 503 &&
    error.code === "DATABASE_UNAVAILABLE"
  );
}
