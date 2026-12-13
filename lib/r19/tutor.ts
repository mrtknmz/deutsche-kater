import { z } from "zod";
import { r19NodeId, r19TopicCode } from "./types";
import type { R19Catalog } from "./types";

export type TutorSource = { title: string; href: string };
export type TutorMessage = {
  role: "user" | "assistant";
  text: string;
  sources?: TutorSource[];
};
const sourceRef = z.object({ topic_code: r19TopicCode, node_id: r19NodeId });
const historyMetadata = z.object({
  edition_id: z.uuid(),
  focus_topic_code: r19TopicCode.nullish(),
  source_refs: z.array(sourceRef).max(30),
});
const sourceLink = z.object({
  title: z.string().min(1).max(500),
  href: z.string().regex(/^\/learn\/R19-T-\d{3}(?:#r19-t\d{3}-n\d{3})?$/),
});
export const tutorConversationSchema = z.object({
  threadId: z.uuid(),
  topicCode: r19TopicCode.nullable(),
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string(),
        sources: z.array(sourceLink).max(30).optional(),
      }),
    )
    .max(24),
  before: z.number().int().positive().nullable(),
  pending: z
    .object({
      requestId: z.uuid(),
      text: z.string().min(1).max(6000),
      topicCode: r19TopicCode.nullable(),
    })
    .nullable()
    .optional(),
});
export type TutorConversation = z.infer<typeof tutorConversationSchema>;
export const tutorHistoryPageSchema = z.object({
  entries: z
    .array(
      z.object({
        id: z.uuid(),
        topicCode: r19TopicCode.nullable(),
        preview: z.string().max(112),
        updatedAt: z.iso.datetime({ offset: true }),
      }),
    )
    .max(12),
  hasMore: z.boolean(),
});
export type TutorHistoryPage = z.infer<typeof tutorHistoryPageSchema>;

export function tutorHistoryTopic(
  metadata: unknown,
  catalog: Pick<R19Catalog, "edition_id" | "topics">,
): string | null {
  const meta = historyMetadata.safeParse(metadata).data;
  if (meta?.edition_id !== catalog.edition_id) return null;
  const focus = meta.focus_topic_code ?? meta.source_refs[0]?.topic_code;
  return catalog.topics.some((topic) => topic.code === focus)
    ? (focus ?? null)
    : null;
}
export const tutorEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("thread"), threadId: z.uuid() }),
  z.object({
    type: z.literal("status"),
    text: z.literal("Yanıt yeniden hazırlanıyor…"),
  }),
  z.object({ type: z.literal("sources"), sources: z.array(sourceLink).max(4) }),
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("done") }),
  z.object({ type: z.literal("error"), error: z.string() }),
]);
export function tutorSourceLinks(
  refs: z.infer<typeof sourceRef>[],
  catalog: Pick<R19Catalog, "topics">,
): TutorSource[] {
  const seen = new Set<string>();
  return refs.flatMap((ref) => {
    const topic = catalog.topics.find((t) => t.code === ref.topic_code);
    if (
      !topic ||
      !ref.node_id.startsWith(topic.id + "-") ||
      seen.has(topic.code)
    )
      return [];
    seen.add(topic.code);
    return [
      { title: topic.title, href: `/learn/${topic.code}#${ref.node_id}` },
    ];
  });
}
export function tutorHistory(
  messages: {
    role: "user" | "assistant";
    message_text: string | null;
    message_json: unknown;
  }[],
  catalog: R19Catalog,
): TutorMessage[] {
  return messages.flatMap((message) => {
    const meta = historyMetadata.safeParse(message.message_json).data;
    if (
      !meta ||
      meta.edition_id !== catalog.edition_id ||
      !message.message_text
    )
      return [];
    return [
      {
        role: message.role,
        text: message.message_text.replace(/<think>[\s\S]*?<\/think>\s*/gi, ""),
        sources:
          message.role === "assistant"
            ? tutorSourceLinks(meta.source_refs, catalog)
            : [],
      },
    ];
  });
}
