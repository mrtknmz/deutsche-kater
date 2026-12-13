import "server-only";
import { createHash } from "node:crypto";
import type { AuthenticatedMember } from "@/lib/auth/member";
import { ApiError } from "@/lib/validation/http";
import { getR19Topic, readR19Topic } from "./source";
import { normalizedSourceText, sourceText, foldedSearch } from "./text";
import { commitLearning, readLearningRecord } from "./personal-learning-store";
import {
  formativeNote,
  nextWordState,
  sameRecallText,
  wordCard,
  wordProfile,
  wordReview,
  type WordMode,
  type WordProfile,
  type StudySource,
} from "./personal-learning-types";
import { personalLearningTool } from "./personal-learning-ai";

export const learningSignature = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const wordKey = (source: StudySource, phrase: string) =>
  "w-" +
  learningSignature([
    source.topicCode,
    source.sourceId,
    sameRecallText(phrase),
  ]).slice(0, 28);
export async function selectionSource(
  topicCode: string,
  sourceId: string,
  phrase: string,
  member?: AuthenticatedMember,
) {
  const topic = member
    ? await readR19Topic(member.db, topicCode)
    : await getR19Topic(topicCode);
  const node = topic.nodes.find((n) => n.id === sourceId);
  const text = node ? normalizedSourceText(sourceText(node.tree)) : "";
  const selected = normalizedSourceText(phrase);
  if (
    !node ||
    !selected ||
    !text.includes(selected) ||
    selected.length > 160 ||
    text.length > 40000
  )
    throw new ApiError(
      400,
      "INVALID_WORD_SOURCE",
      "Dersin içinden bir kelime ya da kısa bir Almanca ifade seçebilirsin.",
    );
  return {
    topic,
    phrase: selected,
    source: {
      topicCode,
      sourceId,
      sourceHash: node.source_sha256,
      quote: text,
    } satisfies StudySource,
  };
}
export async function prepareWord(
  topicCode: string,
  sourceId: string,
  phrase: string,
  signal?: AbortSignal,
  member?: AuthenticatedMember,
  manual = false,
) {
  const selected = await selectionSource(topicCode, sourceId, phrase, member);
  const key = wordKey(selected.source, selected.phrase);
  const existing = await readLearningRecord("word", key, wordCard, member);
  const profile: WordProfile =
    existing.value?.profile ??
    (manual
      ? {
          lemma: selected.phrase,
          meaningTr: "",
          type: "other",
          article: null,
          plural: null,
          past: null,
          valency: null,
          explanationTr: "",
          exampleDe: "",
        }
      : await personalLearningTool(
          "r19_word_profile",
          wordProfile,
          {
            selected: selected.phrase,
            title: selected.topic.title,
            passage: selected.source.quote,
            precedingExplanation: selected.topic.nodes
              .slice(
                Math.max(
                  0,
                  selected.topic.nodes.findIndex((n) => n.id === sourceId) - 2,
                ),
                selected.topic.nodes.findIndex((n) => n.id === sourceId),
              )
              .map((n) => normalizedSourceText(sourceText(n.tree)))
              .join("\n"),
          },
          "Explain the SELECTED EXPRESSION ITSELF, its meaning and useful usage in this context; do not replace a vocabulary explanation with a lecture about the whole sentence-order topic. Supply a concise Turkish meaning, lemma and only useful grammatical details. Include a common noun article/plural or verb past/valency when confidently known from standard German; lexical forms must be reliable, use null when uncertain. Do not invent forms. Give one short German example consistent with this passage and a natural Turkish explanation. The selected expression itself must not be silently replaced.",
          signal,
        ));
  return {
    key,
    phrase: selected.phrase,
    source: selected.source,
    profile,
    existingRevision: existing.revision,
    favorite: existing.value?.favorite ?? false,
  };
}
export async function saveWord(
  input: {
    topicCode: string;
    sourceId: string;
    sourceHash: string;
    phrase: string;
    profile: WordProfile;
    favorite: boolean;
    expectedRevision: number;
  },
  member?: AuthenticatedMember,
) {
  const selected = await selectionSource(
    input.topicCode,
    input.sourceId,
    input.phrase,
    member,
  );
  if (selected.source.sourceHash !== input.sourceHash)
    throw new ApiError(
      409,
      "MATERIAL_CHANGED",
      "Ders güncellendi. Kelimeyi yeniden seçebilirsin.",
    );
  const key = wordKey(selected.source, selected.phrase);
  const before = await readLearningRecord("word", key, wordCard, member);
  if (before.revision !== input.expectedRevision)
    throw new ApiError(
      409,
      "PERSONAL_RECORD_CHANGED",
      "Kelime başka bir yerde güncellendi. Güncel kaydı açabilirsin.",
    );
  const now = new Date().toISOString();
  const empty = { dueAt: now, reviews: 0, successes: 0, lastAt: null };
  const value = wordCard.parse({
    phrase: selected.phrase,
    source: selected.source,
    profile: input.profile,
    favorite: input.favorite,
    states: before.value?.states ?? {
      recognition: empty,
      writing: empty,
      usage: empty,
    },
    nextReviewAt: before.value?.nextReviewAt ?? now,
    searchText: foldedSearch(
      [
        selected.phrase,
        input.profile.lemma,
        input.profile.meaningTr,
        input.profile.valency ?? "",
      ].join(" "),
    ),
  });
  return (
    await commitLearning(
      [{ kind: "word", key, expectedRevision: before.revision, value }],
      member,
    )
  )[0]!;
}
export async function reviewWord(
  input: {
    key: string;
    mode: WordMode;
    response: string;
    rating: number;
    requestId: string;
  },
  signal?: AbortSignal,
  member?: AuthenticatedMember,
) {
  const signature = learningSignature([
    input.key,
    input.mode,
    input.response.trim(),
    input.rating,
  ]);
  const previous = await readLearningRecord(
    "word_review",
    input.requestId,
    wordReview,
    member,
  );
  if (previous.value) {
    if (previous.value.signature !== signature)
      throw new ApiError(
        409,
        "REQUEST_CHANGED",
        "Bu çalışma farklı bir yanıtla kaydedilmiş. Yeni bir deneme başlatabilirsin.",
      );
    return previous;
  }
  const current = await readLearningRecord("word", input.key, wordCard, member);
  if (!current.value)
    throw new ApiError(
      404,
      "WORD_NOT_FOUND",
      "Bu kelime defterinden kaldırılmış.",
    );
  const value = current.value;
  const selected = await selectionSource(
    value.source.topicCode,
    value.source.sourceId,
    value.phrase,
    member,
  );
  if (selected.source.sourceHash !== value.source.sourceHash)
    throw new ApiError(
      409,
      "MATERIAL_CHANGED",
      "Kelimenin kaynak cümlesi güncellendi. Dersten yeniden ekleyebilirsin.",
    );
  const correct =
    input.mode === "writing"
      ? sameRecallText(input.response) === sameRecallText(value.phrase)
      : null;
  const feedback =
    input.mode === "usage"
      ? await personalLearningTool(
          "r19_word_usage",
          formativeNote,
          {
            expression: value.phrase,
            passage: value.source.quote,
            meaning: value.profile.meaningTr,
            learnerResponse: input.response,
          },
          "Give formative feedback on the learner's own German sentence using this expression. Focus on its meaning and grammatical use. Explain at most two useful corrections in Turkish. correctedDe is a natural corrected version; if already correct, preserve it. nextTryTr offers a short related next attempt. Do not assign a numerical grade.",
          signal,
        )
      : null;
  const rating = correct === false ? 0 : input.rating;
  const at = new Date();
  const states = {
    ...value.states,
    [input.mode]: nextWordState(value.states[input.mode], rating, at),
  };
  const nextReviewAt = Object.values(states)
    .map((s) => s.dueAt)
    .sort()[0]!;
  const event = wordReview.parse({
    cardKey: input.key,
    mode: input.mode,
    response: input.response.trim(),
    rating,
    correct,
    feedback,
    signature,
    createdAt: at.toISOString(),
  });
  try {
    return (
      await commitLearning(
        [
          {
            kind: "word",
            key: input.key,
            expectedRevision: current.revision,
            value: { ...value, states, nextReviewAt },
          },
          {
            kind: "word_review",
            key: input.requestId,
            expectedRevision: previous.revision,
            value: event,
          },
        ],
        member,
      )
    )[1]!;
  } catch (error) {
    const replay = await readLearningRecord(
      "word_review",
      input.requestId,
      wordReview,
      member,
    );
    if (replay.value?.signature === signature) return replay;
    throw error;
  }
}
