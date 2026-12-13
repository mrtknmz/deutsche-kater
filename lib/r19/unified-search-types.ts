import { z } from "zod";
export const searchKind = z.enum([
  "all",
  "book",
  "note",
  "word",
  "conversation",
]);
export type SearchKind = z.infer<typeof searchKind>;
export type SearchHit = {
  kind: Exclude<SearchKind, "all">;
  key: string;
  title: string;
  excerpt: string;
  href: string;
  bookmarked?: boolean;
  hasNote?: boolean;
};
export const searchKinds = [
  ["all", "Tümü"],
  ["book", "Ders"],
  ["note", "Notlar ve yer imleri"],
  ["word", "Kelimeler"],
  ["conversation", "Konuşmalar"],
] as const;
export type SearchPayload = {
  hits: SearchHit[];
  hasMore: boolean;
  query: string;
  kind: SearchKind;
  page: number;
  unavailable?: "book" | "personal";
};
export function searchCoverageNotice(
  unavailable: SearchPayload["unavailable"],
) {
  if (unavailable === "book") return "Derslerde arama şu anda tamamlanamadı.";
  if (unavailable === "personal")
    return "Kişisel kayıtlarında arama şu anda tamamlanamadı.";
  return "";
}
export type SearchHitGroup = {
  key: string;
  title: string;
  href: string;
  hits: SearchHit[];
};

/** Group passages by their actual lesson URL; private records remain separate. */
export function groupSearchHits(hits: readonly SearchHit[]): SearchHitGroup[] {
  const groups = new Map<string, SearchHitGroup>();
  for (const [index, hit] of hits.entries()) {
    const topic =
      hit.kind === "book"
        ? /^\/learn\/(R19-T-\d{3})(?:[?#]|$)/u.exec(hit.href)?.[1]
        : undefined;
    const key = topic ? "lesson:" + topic : "record:" + index + ":" + hit.key;
    const group = groups.get(key);
    if (group) group.hits.push(hit);
    else
      groups.set(key, {
        key,
        title: hit.title,
        href: topic ? "/learn/" + topic : hit.href,
        hits: [hit],
      });
  }
  return [...groups.values()];
}
export function searchHref(query: string, kind: SearchKind = "all", page = 1) {
  const params = new URLSearchParams({ q: query });
  if (kind !== "all") params.set("kind", kind);
  if (page > 1) params.set("page", String(page));
  return "/search?" + params;
}
