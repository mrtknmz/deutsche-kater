import { z } from "zod";
import { studyScope, studyMode } from "./study-selection";
import {
  contentHash,
  r19NodeId,
  r19ObjectiveCode,
  r19TopicCode,
} from "./types";

export const learningKind = z.enum([
  "word",
  "word_review",
  "followup",
  "followup_reply",
  "session",
  "workspace",
]);
export type LearningKind = z.infer<typeof learningKind>;
export const personalRecord = z.object({
  kind: learningKind,
  key: z.string(),
  revision: z.number().int().nonnegative(),
  updatedAt: z.string(),
  value: z.unknown().nullable(),
});
export type PersonalRecord<T> = Omit<
  z.infer<typeof personalRecord>,
  "value"
> & { value: T | null };
export const sourceReference = z.object({
  topicCode: r19TopicCode,
  sourceId: r19NodeId,
  sourceHash: contentHash,
  quote: z.string().min(1).max(40000),
});
export type StudySource = z.infer<typeof sourceReference>;
export const wordProfile = z.object({
  lemma: z.string().min(1).max(160),
  meaningTr: z.string().min(1).max(1000),
  type: z.enum(["noun", "verb", "adjective", "expression", "other"]),
  article: z.enum(["der", "die", "das"]).nullable(),
  plural: z.string().max(160).nullable(),
  past: z.string().max(160).nullable(),
  valency: z.string().max(300).nullable(),
  explanationTr: z.string().max(2000),
  exampleDe: z.string().max(1500),
});
export type WordProfile = z.infer<typeof wordProfile>;
export const wordMode = z.enum(["recognition", "writing", "usage"]);
export type WordMode = z.infer<typeof wordMode>;
const recallState = z.object({
  dueAt: z.iso.datetime({ offset: true }),
  reviews: z.number().int().nonnegative(),
  successes: z.number().int().nonnegative(),
  lastAt: z.string().nullable(),
});
export const wordCard = z.object({
  phrase: z.string().min(1).max(160),
  source: sourceReference,
  profile: wordProfile,
  favorite: z.boolean(),
  states: z.object({
    recognition: recallState,
    writing: recallState,
    usage: recallState,
  }),
  nextReviewAt: z.string(),
  searchText: z.string(),
});
export type WordCard = z.infer<typeof wordCard>;
export const formativeNote = z.object({
  summaryTr: z.string().min(5).max(3000),
  correctedDe: z.string().max(2000),
  nextTryTr: z.string().max(1500),
});
export const wordReview = z.object({
  cardKey: z.string(),
  mode: wordMode,
  response: z.string().max(12000),
  rating: z.number().int().min(0).max(3),
  correct: z.boolean().nullable(),
  feedback: formativeNote.nullable(),
  signature: contentHash,
  createdAt: z.string(),
});
export type WordReview = z.infer<typeof wordReview>;
export const followupTask = z.object({
  source: sourceReference,
  sourceRefs: z.array(sourceReference).min(1).max(30),
  originAttemptId: z.number().int().positive(),
  objectiveCode: r19ObjectiveCode,
  explanationTr: z.string().min(10).max(4500),
  questions: z.array(z.string().min(10).max(2000)).length(2),
  stage: z.number().int().min(0).max(1),
  dueAt: z.string(),
  answered: z.number().int().nonnegative(),
  lastReview: z
    .object({
      response: z.string(),
      feedback: formativeNote,
      stage: z.number(),
      at: z.string(),
      key: z.string(),
    })
    .optional(),
});
export type FollowupTask = z.infer<typeof followupTask>;
export const followupReply = z.object({
  taskKey: z.string(),
  stage: z.number().int().min(0).max(1),
  response: z.string().min(3).max(12000),
  feedback: formativeNote,
  signature: contentHash,
  createdAt: z.string(),
});
export type FollowupReply = z.infer<typeof followupReply>;
export type FollowupPreparation = {
  task: PersonalRecord<FollowupTask> | null;
  preparation: "idle" | "preparing" | "retryable" | "ready";
};
export type FollowupWork = FollowupPreparation & {
  practice: PersonalRecord<FollowupReply> | null;
};
export type FollowupSubmission = PersonalRecord<FollowupReply> & {
  task: PersonalRecord<FollowupTask>;
  practiceOnly: boolean;
};
const itemBase = {
  id: z.string().min(1).max(100),
  topicCode: r19TopicCode,
  title: z.string(),
};
export const studyItem = z.discriminatedUnion("kind", [
  z.object({
    ...itemBase,
    kind: z.literal("exercise"),
    objectiveCode: r19ObjectiveCode,
    exerciseCode: z.string().max(150),
    contentHash,
  }),
  z.object({
    ...itemBase,
    kind: z.literal("word"),
    targetKey: z.string().max(240),
    mode: wordMode,
  }),
  z.object({
    ...itemBase,
    kind: z.literal("followup"),
    targetKey: z.string().max(240),
    stage: z.number().int().min(0).max(1),
  }),
]);
export type StudyItem = z.infer<typeof studyItem>;
export const studySession = z.object({
  title: z.string(),
  scope: studyScope.default({ kind: "all" }),
  mode: studyMode.optional(),
  requestedCount: z.number().int().min(1).max(20).optional(),
  status: z.enum(["active", "completed", "abandoned"]),
  items: z.array(studyItem).min(1).max(20),
  completed: z
    .array(
      z.object({
        itemId: z.string(),
        evidenceKey: z.string(),
        completedAt: z.string(),
        skipped: z.boolean().optional(),
      }),
    )
    .max(20),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
});
export type StudySession = z.infer<typeof studySession>;
export const readerPreferences = z.object({
  fontSize: z.number().int().min(17).max(28),
  lineHeight: z.number().min(1.4).max(2.2),
  width: z.enum(["normal", "wide"]),
  focus: z.boolean(),
});
export const defaultReaderPreferences: z.infer<typeof readerPreferences> = {
  fontSize: 20,
  lineHeight: 1.8,
  width: "normal",
  focus: false,
};

/** Word recall is separate from the existing objective engine. Open usage uses
 * the learner's own recall rating; model prose never sets the schedule. */
export function nextWordState(
  previous: WordCard["states"][WordMode],
  rating: number,
  at: Date,
) {
  const successes = rating === 0 ? 0 : previous.successes + 1;
  const days = [1, 3, 7, 14, 30, 60][Math.min(5, Math.max(0, successes - 1))]!;
  const delay = rating === 0 ? 10 * 60_000 : days * 86_400_000;
  return {
    dueAt: new Date(at.getTime() + delay).toISOString(),
    reviews: previous.reviews + 1,
    successes,
    lastAt: at.toISOString(),
  };
}
export function sameRecallText(text: string) {
  return text.normalize("NFKC").trim().replace(/\s+/gu, " ");
}
