import { z } from "zod";
import { r19FeedbackSchema } from "./types";

export const r19OpenAttemptOutcome = z.object({
  saved: z.literal(true),
  attemptId: z.number(),
  pending: z.boolean(),
  feedback: r19FeedbackSchema.nullable(),
  retryable: z.boolean().optional(),
  message: z.string().optional(),
});
export type R19OpenAttemptOutcome = z.infer<typeof r19OpenAttemptOutcome>;

export const r19AttemptOutcome = z.union([
  z.object({
    saved: z.literal(true),
    attemptId: z.number(),
    isCorrect: z.boolean(),
    explanationTr: z.string(),
    countsTowardPractice: z.boolean(),
  }),
  r19OpenAttemptOutcome,
]);
export type R19AttemptOutcome = z.infer<typeof r19AttemptOutcome>;

export type LatestPracticeResults = Record<
  string,
  {
    id: number;
    outcome: R19AttemptOutcome | null;
    status: string;
    canRequestFeedback: boolean;
  } | null
>;
