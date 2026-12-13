import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { MemberClient } from "@/lib/supabase/server";
import { readR19Topic } from "./source";
import { r19TopicCode } from "./types";
import { normalizedSourceText, sourceText } from "./text";
import { ApiError } from "@/lib/validation/http";

export const r19AudioInput = z
  .object({
    editionId: z.uuid(),
    topicCode: r19TopicCode,
    sourceId: z.string().min(1).max(250),
    text: z.string().trim().min(1).max(1200),
    locale: z.enum(["de-DE", "tr-TR"]),
  })
  .strict();
export async function resolveR19Audio(
  db: MemberClient,
  input: z.infer<typeof r19AudioInput>,
) {
  const lesson = await readR19Topic(db, input.topicCode);
  if (lesson.edition_id !== input.editionId)
    throw new ApiError(
      409,
      "MATERIAL_CHANGED",
      "Ders içeriği güncellendi. Sayfayı yenileyebilirsin.",
    );
  const node = lesson.nodes.find((n) => n.id === input.sourceId);
  const diagram = lesson.diagrams.find(
    (d) => `diagram:${d.anchor}` === input.sourceId,
  );
  const available = node
    ? sourceText(node.tree)
    : diagram
      ? [diagram.title, ...diagram.labels, diagram.caption].join(" ")
      : "";
  const text = normalizedSourceText(input.text);
  if (!text || !normalizedSourceText(available).includes(text))
    throw new ApiError(
      400,
      "SOURCE_TEXT_REQUIRED",
      "Dinlenecek metni dersin içinden seçebilirsin.",
    );
  const identity = createHash("sha256")
    .update(input.sourceId + ":" + lesson.body_sha256)
    .digest("hex")
    .slice(0, 24);
  return {
    sourceKey: `r19_${lesson.edition_id}_${identity}`,
    text,
    locale: input.locale,
    kind: "tts" as const,
  };
}
