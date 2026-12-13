import "server-only";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { materialResult } from "./source";
import { r19TopicCode, type R19Catalog } from "./types";
import {
  tutorHistory,
  tutorHistoryTopic,
  type TutorConversation,
  type TutorHistoryPage,
} from "./tutor";

const conversationSize = 24;
const historySize = 12;
const messageRow = z.object({
  id: z.number().int().positive(),
  role: z.enum(["user", "assistant"]),
  message_text: z.string().nullable(),
  message_json: z.unknown(),
  request_id: z.uuid().nullable().optional(),
});
const threadMatch = ",topic_match:tutor_messages!inner(id)";
const matchesTopic = "topic_match.message_json->>focus_topic_code";

export async function getTutorHistoryPage(
  catalog: R19Catalog,
  topic: string | undefined,
  page: number,
  search = "",
): Promise<TutorHistoryPage> {
  const { db } = await getMember();
  const edition = catalog.edition_id;
  const rows = materialResult(
    await db.rpc("r19_search_tutor_history", {
      p_edition_id: edition,
      p_query: search,
      p_topic_code: topic ?? null,
      p_limit: historySize + 1,
      p_offset: (page - 1) * historySize,
    }),
    z.array(
      z.object({
        id: z.uuid(),
        updated_at: z.string(),
        topic_code: z.string().nullable(),
        preview: z.string(),
      }),
    ),
  );
  return {
    entries: rows.slice(0, historySize).map((row) => ({
      id: row.id,
      updatedAt: row.updated_at,
      preview: row.preview,
      topicCode:
        topic ??
        (catalog.topics.some((t) => t.code === row.topic_code)
          ? row.topic_code
          : null),
    })),
    hasMore: rows.length > historySize,
  };
}

export async function getTutorConversation(
  catalog: R19Catalog,
  filters: { threadId?: string; topic?: string; before?: number } = {},
): Promise<TutorConversation | null> {
  const { db, userId } = await getMember();
  const edition = catalog.edition_id;
  let query = db
    .from("tutor_threads")
    .select(
      "id,tutor_messages(id,role,message_text,message_json,request_id)" +
        (filters.topic ? threadMatch : ""),
    )
    .eq("user_id", userId)
    .eq("material_edition_id", edition)
    .is("archived_at", null)
    .eq("tutor_messages.user_id", userId)
    .eq("tutor_messages.material_edition_id", edition)
    .in("tutor_messages.role", ["user", "assistant"]);
  if (filters.threadId) query = query.eq("id", filters.threadId);
  if (filters.before) query = query.lt("tutor_messages.id", filters.before);
  if (filters.topic)
    query = query
      .eq("topic_match.user_id", userId)
      .eq("topic_match.material_edition_id", edition)
      .eq("topic_match.role", "user")
      .eq(matchesTopic, filters.topic)
      .limit(1, { referencedTable: "topic_match" });
  const row = materialResult(
    await query
      .order("id", { ascending: false, referencedTable: "tutor_messages" })
      .limit(conversationSize + 1, { referencedTable: "tutor_messages" })
      .order("updated_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
    z.object({ id: z.uuid(), tutor_messages: z.array(messageRow) }).nullable(),
  );
  if (!row) return null;
  const newest = row.tutor_messages.slice(0, conversationSize);
  const last = newest[0];
  const meta = z
    .object({
      edition_id: z.string(),
      request_topic_code: r19TopicCode.nullish(),
    })
    .safeParse(last?.message_json).data;
  const pending =
    !filters.before &&
    last?.role === "user" &&
    last.request_id &&
    last.message_text &&
    meta?.edition_id === catalog.edition_id
      ? {
          requestId: last.request_id,
          text: last.message_text,
          topicCode: meta.request_topic_code ?? null,
        }
      : null;
  return {
    threadId: row.id,
    topicCode:
      filters.topic ??
      newest
        .map((msg) => tutorHistoryTopic(msg.message_json, catalog))
        .find(Boolean) ??
      null,
    messages: tutorHistory([...newest].reverse(), catalog),
    before:
      row.tutor_messages.length > conversationSize
        ? (newest.at(-1)?.id ?? null)
        : null,
    pending,
  };
}
