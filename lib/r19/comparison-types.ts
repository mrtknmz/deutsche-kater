import { z } from "zod";
export const comparisonExamples = z
  .object({
    situations: z
      .array(
        z
          .object({
            contextTr: z.string().min(5).max(800),
            leftDe: z.string().min(5).max(1200),
            leftTr: z.string().min(3).max(1200),
            rightDe: z.string().min(5).max(1200),
            rightTr: z.string().min(3).max(1200),
            explanationTr: z.string().min(10).max(2000),
          })
          .strict(),
      )
      .length(2),
  })
  .strict();
export const savedComparison = comparisonExamples.extend({
  pairId: z.string(),
  sourceHash: z.string().regex(/^[a-f0-9]{64}$/u),
  requestId: z.uuid(),
  createdAt: z.string(),
});
// Keep stored v1 examples readable; only newly generated headings are shorter.
export const freshComparisonExamples = comparisonExamples.extend({
  situations: z
    .array(
      comparisonExamples.shape.situations.element.extend({
        contextTr: z.string().min(5).max(120),
      }),
    )
    .length(2),
});
export const newComparisonSentences = freshComparisonExamples.extend({
  situations: z
    .array(
      freshComparisonExamples.shape.situations.element.omit({
        explanationTr: true,
      }),
    )
    .length(2),
});
export function correctComparisonConstructions(
  pairId: string,
  value: z.infer<typeof newComparisonSentences>,
) {
  const tokens: Record<string, [RegExp, RegExp]> = {
    "obwohl-trotzdem": [/\bobwohl\b/iu, /\btrotzdem\b/iu],
    "weil-deshalb": [/\bweil\b/iu, /\bdeshalb\b/iu],
    "als-wenn": [/\bals\b/iu, /\bwenn\b/iu],
    "dass-zu": [/\bdass\b/iu, /(?:\bzu\b|\b\p{L}+zu\p{L}+(?:en|n)\b)/iu],
    "um-zu-damit": [/\bum\b/iu, /\bdamit\b/iu],
    "wo-wohin": [
      /\b(?:an|am|auf|hinter|in|im|neben|über|unter|vor|zwischen)\b/iu,
      /\b(?:an|ans|auf|hinter|in|ins|neben|über|unter|vor|zwischen)\b/iu,
    ],
    "nicht-kein": [/\bnicht\b/iu, /\bkein(?:e|en|em|er|es)?\b/iu],
    "werden-sein-passiv": [/\b(?:wird|werden)\b/iu, /\b(?:ist|sind)\b/iu],
  };
  const patterns = tokens[pairId];
  return (
    !!patterns &&
    value.situations.every(
      (s) => patterns[0].test(s.leftDe) && patterns[1].test(s.rightDe),
    )
  );
}
export type ComparisonExamples = z.infer<typeof savedComparison>;
export type ComparisonCache = {
  revision: number;
  value: ComparisonExamples | null;
};
export function distinctComparisonExamples(
  value: z.infer<typeof comparisonExamples>,
) {
  const normalize = (s: string) =>
    s.normalize("NFKC").trim().toLocaleLowerCase("de").replace(/\s+/gu, " ");
  return (
    value.situations.every(
      (s) => normalize(s.leftDe) !== normalize(s.rightDe),
    ) &&
    normalize(value.situations[0]!.leftDe) !==
      normalize(value.situations[1]!.leftDe) &&
    normalize(value.situations[0]!.rightDe) !==
      normalize(value.situations[1]!.rightDe)
  );
}
export function novelComparisonExamples(
  value: z.infer<typeof comparisonExamples>,
  sources: string[],
) {
  const words = (s: string) =>
    s
      .normalize("NFKC")
      .toLocaleLowerCase("de")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const originals = sources.map(words);
  return (
    distinctComparisonExamples(value) &&
    value.situations.every((s) =>
      [s.leftDe, s.rightDe].every((example) => {
        const normalized = words(example);
        return (
          normalized.length >= 10 &&
          !originals.some((source) => source.includes(normalized))
        );
      }),
    )
  );
}
