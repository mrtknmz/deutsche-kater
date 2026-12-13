import { z } from "zod";
import { r19TopicCode, type R19Catalog } from "./types";

export const studyMode = z.enum(["mixed", "reviews", "words", "mistakes"]);
export const studyScope = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("all") }).strict(),
  z
    .object({
      kind: z.literal("chapter"),
      chapterId: z.string().regex(/^r19-c\d{2}$/u),
    })
    .strict(),
  z.object({ kind: z.literal("topic"), topicCode: r19TopicCode }).strict(),
]);
export type StudyScope = z.infer<typeof studyScope>;
export function studyScopeKey(scope: StudyScope) {
  return scope.kind === "all"
    ? "all"
    : scope.kind === "chapter"
      ? scope.chapterId
      : scope.topicCode;
}
export function resolveStudyScope(scope: StudyScope, catalog: R19Catalog) {
  const topics = catalog.topics.filter(
    (t) =>
      scope.kind === "all" ||
      (scope.kind === "topic"
        ? t.code === scope.topicCode
        : t.chapter_id === scope.chapterId),
  );
  if (!topics.length) throw Error("STUDY_SCOPE_NOT_FOUND");
  const chapter =
    scope.kind === "chapter"
      ? catalog.chapters.find((c) => c.id === scope.chapterId)
      : undefined;
  if (scope.kind === "chapter" && !chapter)
    throw Error("STUDY_SCOPE_NOT_FOUND");
  return {
    label:
      scope.kind === "all"
        ? "Tüm konular"
        : scope.kind === "topic"
          ? topics[0]!.title
          : `Bölüm ${String(chapter!.order).padStart(2, "0")} · ${chapter!.title}`,
    topicCodes: topics.map((t) => t.code),
    goalCodes: topics.flatMap((t) => t.objectives.map((o) => o.code)),
  };
}
export function scopeFromParams(params: {
  chapter?: string;
  topic?: string;
}): StudyScope {
  if (params.topic)
    return studyScope.parse({ kind: "topic", topicCode: params.topic });
  if (params.chapter)
    return studyScope.parse({ kind: "chapter", chapterId: params.chapter });
  return { kind: "all" };
}
