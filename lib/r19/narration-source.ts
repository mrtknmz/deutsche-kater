import "server-only";
import { createHash } from "node:crypto";
import { cache } from "react";
import { z } from "zod";
import { buildNarration, narrationRecipe } from "./narration";
import { narrationLanguageGuide } from "@/lib/audio/lesson-language-guide";
import { getR19Topic, readR19Topic } from "./source";
import { contentHash, r19TopicCode, type R19Topic } from "./types";
import { ApiError } from "@/lib/validation/http";
import type { MemberClient } from "@/lib/supabase/server";

const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
function narrationFor(topic: R19Topic) {
  const parts = buildNarration(topic);
  if (!parts.length)
    throw new ApiError(
      503,
      "NARRATION_UNAVAILABLE",
      "Bu dersin sesi şu anda hazırlanamadı.",
    );
  const planId = digest(
    JSON.stringify([narrationRecipe, topic.id, topic.body_sha256, parts]),
  );
  return { topic, parts, planId };
}
export async function readLessonNarration(db: MemberClient, topicCode: string) {
  return narrationFor(await readR19Topic(db, topicCode));
}
export const getLessonNarration = cache(async (topicCode: string) =>
  narrationFor(await getR19Topic(topicCode)),
);
export const lessonNarrationRequest = z
  .object({
    editionId: z.uuid(),
    topicCode: r19TopicCode,
    planId: contentHash,
    part: z.number().int().min(0).max(511).optional(),
  })
  .strict();

export async function narrationMaterial(
  db: MemberClient,
  input: z.infer<typeof lessonNarrationRequest>,
) {
  const { topic, parts, planId } = await readLessonNarration(
    db,
    input.topicCode,
  );
  if (topic.edition_id !== input.editionId || input.planId !== planId)
    throw new ApiError(
      409,
      "MATERIAL_CHANGED",
      "Ders güncellendi. Sayfayı yenileyebilirsin.",
    );
  if (input.part === undefined)
    return {
      planId,
      partCount: parts.length,
      sections: parts.map((p) => ({
        label: p.label,
        anchors: [...new Set(p.fragments.map((f) => f.anchor))],
      })),
    };
  const part = parts[input.part];
  if (!part)
    throw new ApiError(
      404,
      "NARRATION_PART_MISSING",
      "Bu dinleme bölümü bulunamadı.",
    );
  const identity = digest(planId + ":" + input.part).slice(0, 24);
  const languageGuide = narrationLanguageGuide(
    topic.code,
    input.part,
    part.text,
  );
  return {
    sourceKey: "r19_" + topic.edition_id + "_" + identity,
    text: part.text,
    locale: "tr-TR" as const,
    kind: "tts" as const,
    narration: true as const,
    ...(languageGuide && { languageGuide }),
  };
}
