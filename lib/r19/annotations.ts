import { z } from "zod";
import { r19NodeId, r19TopicCode } from "./types";

export const annotationSource = z.union([z.literal(""), r19NodeId]);
export const personalAnnotation = z.object({
  topicCode: r19TopicCode,
  sourceId: annotationSource,
  note: z.string().max(8000),
  bookmarked: z.boolean(),
  revision: z.number().int().positive(),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type PersonalAnnotation = z.infer<typeof personalAnnotation>;
export type PersonalAnnotationEntry = PersonalAnnotation & { title: string };
export const annotationInput = z
  .object({
    editionId: z.uuid(),
    topicCode: r19TopicCode,
    sourceId: annotationSource,
    expectedRevision: z.number().int().min(0),
    note: z.string().max(8000).optional(),
    bookmarked: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) => value.note !== undefined || value.bookmarked !== undefined,
  );

export async function savePersonalAnnotation(
  input: z.infer<typeof annotationInput>,
  signal?: AbortSignal,
) {
  const response = await fetch("/api/r19/annotations", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
    signal,
  });
  const body = await response.json();
  if (!response.ok)
    throw new Error(
      typeof body.error === "string"
        ? body.error
        : "Notun kaydedilemedi. Yeniden deneyebilirsin.",
    );
  return z.object({ saved: personalAnnotation.nullable() }).parse(body).saved;
}
