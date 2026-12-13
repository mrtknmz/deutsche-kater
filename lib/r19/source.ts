import "server-only";
import { cache } from "react";
import { createHash } from "node:crypto";
import { z } from "zod";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { foldedSearch, normalizedSourceText, sourceText } from "./text";
import release from "@/content/r19/release.json";
import { getMember, type AuthenticatedMember } from "@/lib/auth/member";
import type { MemberClient } from "@/lib/supabase/server";
import { ApiError, dbResult } from "@/lib/validation/http";
import { germanIndexEntries, germanIndexHits } from "./german-index";
import {
  r19CatalogSchema,
  r19TopicSchema,
  r19TopicCode,
  r19ObjectiveCode,
  r19SearchHit,
  r19SearchSchema,
  r19ProgressSchema,
  r19PracticeSchema,
  r19ReadingInput,
  r19ReadingResult,
} from "./types";

export const R19_EDITION_ID = release.edition_id;
export const R19_CURRICULUM_ID = release.curriculum_id;
export const R19_SOURCE_HASH = release.source_lock.corpus_sha256;
export function materialResult<T>(
  result: { data: unknown; error: { code?: string } | null },
  schema: z.ZodType<T>,
): T {
  if (result.error?.code === "55000")
    throw new ApiError(
      409,
      "MATERIAL_CHANGED",
      "Ders içeriği güncellendi. Sayfayı yenileyip kaldığın yerden devam edebilirsin.",
    );
  if (result.error?.code === "22023")
    throw new ApiError(
      400,
      "INVALID_MATERIAL_REQUEST",
      "Bu konu veya yanıt bulunamadı. Sayfayı yenileyip tekrar deneyebilirsin.",
    );
  return dbResult(result, schema);
}
function current<T extends { edition_id: string }>(value: T): T {
  if (value.edition_id !== R19_EDITION_ID)
    throw new ApiError(
      409,
      "MATERIAL_CHANGED",
      "Ders içeriği güncellendi. Sayfayı yenileyebilirsin.",
    );
  return value;
}
function hash(value: string) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}
export async function readR19Catalog(db: MemberClient) {
  return current(
    materialResult(await db.rpc("r19_get_catalog"), r19CatalogSchema),
  );
}
export const getR19Catalog = cache(async () =>
  readR19Catalog((await getMember()).db),
);
const r19ReaderLinks = z.array(
  z.object({ anchor: z.string().min(1), code: r19TopicCode }),
);
export async function readR19ReaderCatalog(db: MemberClient) {
  // The member-visible edition already owns the unique anchors and their order.
  // Offline copies only need these links, with the same shape as older copies.
  const topics = materialResult(
    await db
      .from("material_topics")
      .select("anchor,code:topic_code")
      .eq("edition_id", R19_EDITION_ID)
      .order("sort_order"),
    r19ReaderLinks,
  );
  if (topics.length !== release.counts.topics)
    throw new ApiError(
      503,
      "MATERIAL_INTEGRITY",
      "Ders bağlantıları şu anda yüklenemiyor. Biraz sonra tekrar deneyebilirsin.",
    );
  return { edition_id: R19_EDITION_ID, topics };
}
export async function readR19Topic(db: MemberClient, code: string) {
  const parsed = r19TopicCode.safeParse(code);
  if (!parsed.success)
    throw new ApiError(404, "TOPIC_NOT_FOUND", "Bu konu bulunamadı.");
  const topic = current(
    materialResult(
      await db.rpc("r19_get_topic", { p_topic_code: parsed.data }),
      r19TopicSchema,
    ),
  );
  const joined =
    topic.nodes.map((n) => n.leading + n.markdown).join("") + topic.trailing;
  if (
    joined !== topic.body_markdown ||
    hash(joined) !== topic.body_sha256 ||
    topic.nodes.some(
      (n) =>
        hash(n.markdown) !== n.source_sha256 ||
        !n.id.startsWith(topic.id + "-"),
    ) ||
    topic.diagrams.some(
      (d) =>
        d.topic_id !== topic.id ||
        !topic.nodes.some((n) => n.id === d.after_node_id),
    )
  )
    throw new ApiError(
      503,
      "MATERIAL_INTEGRITY",
      "Ders metni şu anda yüklenemiyor. Biraz sonra tekrar deneyebilirsin.",
    );
  return topic;
}
export const getR19Topic = cache(async (code: string) =>
  readR19Topic((await getMember()).db, code),
);
const bookPageSize = 12;
const searchMarkdown = unified().use(remarkParse).use(remarkGfm);
const plainSearchExcerpt = (markdown: string) =>
  normalizedSourceText(sourceText(searchMarkdown.parse(markdown)));

export async function searchR19BookPage(
  query: string,
  page: number,
  member: AuthenticatedMember,
) {
  const needle = z.string().trim().min(2).max(100).parse(query);
  const number = z.number().int().min(1).max(2000).parse(page);
  const { db } = member;
  const index = germanIndexEntries(needle).map((hit) => ({
    source_id: hit.sourceId,
    excerpt: hit.excerpt,
    score: hit.score,
  }));
  const rows = materialResult(
    await db.rpc("r19_search_book_page", {
      p_edition_id: R19_EDITION_ID,
      p_query: needle,
      p_index_hits: index,
      p_limit: bookPageSize + 1,
      p_offset: (number - 1) * bookPageSize,
    }),
    z.array(r19SearchHit).max((bookPageSize + 1) * 4),
  );
  const groups = [...new Set(rows.map((hit) => hit.topic_code))];
  const included = new Set(groups.slice(0, bookPageSize));
  return {
    hits: rows
      .filter((row) => included.has(row.topic_code))
      .map((row) => ({
        ...row,
        excerpt: plainSearchExcerpt(row.excerpt),
      })),
    hasMore: groups.length > bookPageSize,
  };
}
export async function searchR19(query: string, member?: AuthenticatedMember) {
  const value = z.string().trim().min(2).max(200).parse(query);
  const { db } = member ?? (await getMember());
  const [raw, catalog] = await Promise.all([
    db.rpc("r19_search", { p_query: value, p_limit: 20 }),
    readR19Catalog(db),
  ]);
  const hits = materialResult(raw, r19SearchSchema);
  const needle = foldedSearch(value);
  const original = value.normalize("NFC").toLowerCase();
  const titles = catalog.topics
    .filter((t) => foldedSearch(`${t.title} ${t.de_title}`).includes(needle))
    .map((t) => ({
      topic_code: t.code,
      topic_title: t.title,
      source_node_id: `${t.id}-n001`,
      fragment: t.anchor,
      excerpt: t.de_title,
      score: normalizedSourceText(`${t.title} ${t.de_title}`)
        .toLowerCase()
        .includes(original)
        ? 3
        : 1,
    }));
  const seen = new Set<string>();
  return [
    ...germanIndexHits(value, catalog.topics),
    ...titles,
    ...hits.map((h) => ({
      ...h,
      excerpt: plainSearchExcerpt(h.excerpt),
    })),
  ]
    .sort((a, b) => b.score - a.score)
    .filter((h) => {
      const key = h.topic_code + ":" + h.fragment;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 20);
}
export const getR19Progress = cache(async () => {
  const { db } = await getMember();
  return current(
    materialResult(await db.rpc("r19_get_progress"), r19ProgressSchema),
  );
});
export const getR19Practice = cache(async (code: string) => {
  const value = r19ObjectiveCode.parse(code);
  const { db } = await getMember();
  return current(
    materialResult(
      await db.rpc("r19_get_practice", { p_objective_code: value }),
      r19PracticeSchema,
    ),
  );
});
/** Call only after an actual page view or an explicit learner action, never during prefetch. */
export async function recordR19Reading(
  input: z.infer<typeof r19ReadingInput>,
  db: MemberClient,
) {
  const value = r19ReadingInput.parse(input);
  return materialResult(
    await db.rpc("r19_record_reading", {
      p_edition_id: value.editionId,
      p_topic_code: value.topicCode,
      p_event: value.event,
      p_self_assessment:
        value.event === "self_assessed" ? value.selfAssessment : null,
    }),
    r19ReadingResult,
  );
}
