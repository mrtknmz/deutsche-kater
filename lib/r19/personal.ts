import "server-only";
import { z } from "zod";
import { getMember, type AuthenticatedMember } from "@/lib/auth/member";
import { materialResult, R19_EDITION_ID } from "./source";
import { annotationSource, type PersonalAnnotationEntry } from "./annotations";
import { r19TopicCode } from "./types";

const row = z.object({
  source_id: annotationSource,
  note_text: z.string().max(8000),
  bookmarked: z.boolean(),
  revision: z.number().int().positive(),
  updated_at: z.iso.datetime({ offset: true }),
  topic: z.object({ topic_code: r19TopicCode, title: z.string() }),
});
export async function getPersonalAnnotations(
  filters: {
    topicCode?: string;
    kind?: "notes" | "bookmarks";
    query?: string;
    page?: number;
  } = {},
  member?: AuthenticatedMember,
) {
  const { db, userId } = member ?? (await getMember());
  let query = db
    .from("r19_personal_annotations")
    .select(
      "source_id,note_text,bookmarked,revision,updated_at,topic:material_topics!inner(topic_code,title)",
    )
    .eq("user_id", userId)
    .eq("material_edition_id", R19_EDITION_ID);
  if (filters.topicCode)
    query = query.eq("topic.topic_code", filters.topicCode);
  if (filters.kind === "notes") query = query.neq("note_text", "");
  if (filters.kind === "bookmarks") query = query.eq("bookmarked", true);
  if (filters.query)
    query = query.ilike(
      "note_text",
      "%" + filters.query.replace(/[\\%_]/gu, "\\$&") + "%",
    );
  const size = filters.topicCode ? 512 : 20;
  const start = ((filters.page ?? 1) - 1) * size;
  const rows = materialResult(
    await query
      .order("updated_at", { ascending: false })
      .order("topic_id")
      .order("source_id")
      .range(start, start + size),
    z.array(row),
  );
  const entries: PersonalAnnotationEntry[] = rows
    .slice(0, size)
    .map((entry) => ({
      topicCode: entry.topic.topic_code,
      sourceId: entry.source_id,
      title: entry.topic.title,
      note: entry.note_text,
      bookmarked: entry.bookmarked,
      revision: entry.revision,
      updatedAt: entry.updated_at,
    }));
  return { entries, hasMore: rows.length > size };
}
