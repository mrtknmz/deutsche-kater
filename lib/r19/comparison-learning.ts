import "server-only";
import { createHash } from "node:crypto";
import { ApiError } from "@/lib/validation/http";
import { getErrors } from "@/lib/db/queries";
import { getR19Catalog, getR19Topic } from "./source";
import { sourceText, normalizedSourceText } from "./text";
import { comparisonFor, comparisons } from "./comparison-content";
import {
  comparisonSourceLock,
  reviewedComparisonHash,
} from "./comparison-source-lock";
import {
  newComparisonSentences,
  correctComparisonConstructions,
  novelComparisonExamples,
  savedComparison,
  type ComparisonCache,
} from "./comparison-types";
import { readLearningRecord, commitLearning } from "./personal-learning-store";
import { personalLearningTool } from "./personal-learning-ai";
export const comparisonRecipe =
  "r19-comparisons-v4-typed-examples-authored-teaching";

export async function comparisonMaterial(pairId: string) {
  const pair = comparisonFor(pairId);
  if (!pair)
    throw new ApiError(
      404,
      "COMPARISON_NOT_FOUND",
      "Bu karşılaştırma bulunamadı.",
    );
  const topics = await Promise.all(pair.topics.map(getR19Topic));
  const passages = topics.flatMap((t) =>
    Object.entries(comparisonSourceLock[t.code] ?? {}).map(
      ([sourceId, hash]) => {
        const node = t.nodes.find(
          (n) =>
            n.id === sourceId &&
            reviewedComparisonHash(sourceId, hash, n.source_sha256),
        );
        if (!node)
          throw new ApiError(
            409,
            "MATERIAL_CHANGED",
            "Ders güncellendi. Karşılaştırmayı yeniden açabilirsin.",
          );
        return {
          topicCode: t.code,
          sourceId,
          sourceHash: node.source_sha256,
          quote: normalizedSourceText(sourceText(node.tree)),
        };
      },
    ),
  );
  if (!passages.length)
    throw new ApiError(
      503,
      "MATERIAL_INTEGRITY",
      "Karşılaştırmanın dersi şu anda açılamadı.",
    );
  const sourceHash = createHash("sha256")
    .update(
      JSON.stringify([
        comparisonRecipe,
        pair,
        passages.map((p) => [p.sourceId, p.sourceHash]),
      ]),
    )
    .digest("hex");
  return { pair, passages, sourceHash, topics };
}
export async function comparisonRecommendations() {
  const [catalog, errors] = await Promise.all([getR19Catalog(), getErrors()]);
  const unresolved = errors.filter((e) => !e.resolved_at);
  return comparisons
    .map((pair) => ({
      pair,
      related: catalog.topics.some(
        (t) =>
          pair.topics.includes(t.code) &&
          t.objectives.some((o) =>
            unresolved.some((e) => e.objective_id === o.id),
          ),
      ),
    }))
    .sort((a, b) => Number(b.related) - Number(a.related));
}
export async function getComparisonCache(
  pairId: string,
  verified?: Awaited<ReturnType<typeof comparisonMaterial>>,
): Promise<ComparisonCache> {
  const material =
      verified?.pair.id === pairId
        ? verified
        : await comparisonMaterial(pairId),
    record = await readLearningRecord(
      "workspace",
      "comparison:" + pairId,
      savedComparison,
    );
  return {
    revision: record.revision,
    value:
      record.value?.sourceHash === material.sourceHash &&
      record.value.pairId === pairId
        ? record.value
        : null,
  };
}
export async function prepareComparison(
  input: { pairId: string; requestId: string; expectedRevision: number },
  signal?: AbortSignal,
): Promise<ComparisonCache> {
  const material = await comparisonMaterial(input.pairId),
    key = "comparison:" + input.pairId,
    before = await readLearningRecord("workspace", key, savedComparison);
  if (
    before.value?.requestId === input.requestId &&
    before.value.sourceHash === material.sourceHash
  )
    return { revision: before.revision, value: before.value };
  if (before.revision !== input.expectedRevision)
    throw new ApiError(
      409,
      "COMPARISON_CHANGED",
      "Örnekler başka bir yerde yenilendi. Güncel örnekleri açabilirsin.",
    );
  const [catalog, errors] = await Promise.all([getR19Catalog(), getErrors()]);
  const goalIds = new Set(
    catalog.topics
      .filter((t) => material.pair.topics.includes(t.code))
      .flatMap((t) => t.objectives.map((o) => o.id)),
  );
  const focus = errors
    .filter((e) => !e.resolved_at && goalIds.has(e.objective_id))
    .slice(0, 5)
    .map((e) => ({ type: e.error_types?.code, label: e.error_types?.label }));
  const bindTeaching = (value: {
    situations: {
      contextTr: string;
      leftDe: string;
      leftTr: string;
      rightDe: string;
      rightTr: string;
    }[];
  }) => ({
    situations: value.situations.map((s) => ({
      ...s,
      explanationTr: material.pair.intro,
    })),
  });
  const acceptExamples = (
    value: Parameters<typeof correctComparisonConstructions>[1],
  ) =>
    correctComparisonConstructions(input.pairId, value) &&
    novelComparisonExamples(bindTeaching(value), [
      ...material.passages.map((p) => p.quote),
      ...material.pair.sides.map((s) => s.example),
    ]) &&
    value.situations.every((s) =>
      Object.values(s).every((t) => !t.includes("\\")),
    );
  const draft = await personalLearningTool(
    "r19_comparison_examples",
    newComparisonSentences,
    { comparison: material.pair, passages: material.passages, focus },
    "Prepare exactly two NEW and clearly different everyday situations, each illustrated by a complete leftDe sentence using the LEFT construction and a complete rightDe sentence using the RIGHT construction. Use the passages as authority for grammar, not as sentences to copy: invent fresh people, objects, places and events. NEVER repeat any complete German sentence from passages or comparison.sides. A familiar grammatical pattern may recur, but the new situation and wording must be different. Choose plausible, clear contrasts: an obwohl/trotzdem pair must describe something that would reasonably be unexpected. Both sides must fit their stated situation; they need not mean the same thing when the distinction inherently changes who does what. Translate each accurately into Turkish. contextTr is a short, natural Turkish mini-heading of two to seven words such as Soğuk bir günde yürüyüş; avoid bureaucratic wording such as kişinin ... kararı, ... gereken durum or ... anlatırken. Do not return any grammar explanation; the page already supplies carefully authored rules. In EACH situation leftDe MUST use the LEFT construction and rightDe MUST use the RIGHT construction; do not put two nicht sentences in one pair and two kein sentences in another. The passive examples must both be in Präsens. Preserve every umlaut: aufzubrühen, not aufzubruhen. focus contains only observed unresolved error categories; never claim the learner wrote an unsupplied sentence. No formal commands, machine labels, praise, quiz, score, schedule, invented exception or diagnosis. Preserve comparison.nuance and the scope of each source rule. Use standard idiomatic German. Do not assume that movement always means Akkusativ, same subject always allows zu, or a fronted constituent forces the subject immediately after the finite verb. Return the tool call only, without speech.",
    signal,
    (value) => acceptExamples(value),
  );
  const examples = await personalLearningTool(
    "r19_comparison_polish",
    newComparisonSentences,
    { comparison: material.pair, passages: material.passages, draft },
    "You are checking a draft, not endorsing it. Correct every German sentence, its Turkish translation and explanation against the supplied comparison rules and source nuance. Preserve the two distinct new situations but fix any misleading wording. The Turkish must express the SAME tense, person, negation, purpose and modality as the German; never add a past-tense alternative to wird + Partizip II in Präsens. Do not present state passive as a different tense from event passive. Use natural teacher Turkish and correct every typo. Do not return grammar explanation; the page uses authored teaching. Check EACH pair individually: leftDe uses the LEFT construction and rightDe uses the RIGHT construction. Never regroup examples by construction across situations. The passive pair uses Präsens in both sentences. Check every umlaut, accent and letter, including aufzubrühen. A finite verb, not a situation or subject, moves to the end of an ordinary subordinate clause. Do not claim nicht generally follows the verb or that every direction takes Akkusativ; retain the exact source restrictions. Same subject does not force zu and damit may have the same subject. Avoid an awkward bitten + dass construction; choose an idiomatic supported main verb if using dass. Use normal quotes, never literal backslashes or escaped quotation marks in the field values. Avoid bureaucratic headings and formal commands. German orthography follows standard German in Germany, including draußen. Keep all examples original and idiomatic. Return the corrected function call only.",
    signal,
    acceptExamples,
  );
  const value = savedComparison.parse({
    ...bindTeaching(examples),
    pairId: input.pairId,
    sourceHash: material.sourceHash,
    requestId: input.requestId,
    createdAt: new Date().toISOString(),
  });
  try {
    const saved = (
      await commitLearning([
        { kind: "workspace", key, expectedRevision: before.revision, value },
      ])
    )[0]!;
    return {
      revision: saved.revision,
      value: savedComparison.parse(saved.value),
    };
  } catch (error) {
    const saved = await readLearningRecord("workspace", key, savedComparison);
    if (
      saved.value?.requestId === input.requestId &&
      saved.value.sourceHash === material.sourceHash
    )
      return { revision: saved.revision, value: saved.value };
    throw error;
  }
}
