import type { Grade } from "@/lib/validation/inputs";
import { dayKey, scheduleReview } from "./schedule";

export type MasteryState = {
  mastery_score: number;
  attempts_count: number;
  correct_count: number;
  streak_correct: number;
  first_seen_at: string | null;
  first_unlocked_at: string | null;
  first_mastered_at: string | null;
  last_attempt_at: string | null;
  last_review_at: string | null;
  next_review_at: string | null;
  current_review_step: number | null;
  status: string;
  updated_at: string;
};
export type Criterion = { code: string; maxScore: number };
/** Criterion IDs/weights come from frozen DB content, never the request or model. */
export function rubricPerformance(grade: Grade, criteria: Criterion[]): number {
  if (!criteria.length || criteria.some((c) => c.maxScore <= 0))
    throw new Error("Missing assessment criteria");
  if (
    grade.criterionScores.length !== criteria.length ||
    new Set(grade.criterionScores.map((c) => c.code)).size !== criteria.length
  )
    throw new Error("Incomplete rubric evidence");
  const total = criteria.reduce((sum, c) => sum + c.maxScore, 0);
  const score =
    criteria.reduce((sum, c) => {
      const result = grade.criterionScores.find((r) => r.code === c.code);
      if (!result || !result.evidence.trim())
        throw new Error("Missing criterion evidence");
      return sum + (result.score / 100) * c.maxScore;
    }, 0) / total;
  if (grade.overallResult === "insufficient_evidence")
    return Math.min(score, 0.4);
  if (grade.retryRequired || grade.errors.some((e) => e.severity === 3))
    return Math.min(score, 0.74);
  return Math.round(score * 10000) / 10000;
}
export function adaptiveDepth(input: {
  fastTrack: boolean;
  performance: number | null;
  highConfidenceWrong: boolean;
  errorPressure: number;
  retryRequired?: boolean;
}): "core" | "deep" {
  // An unseen objective receives the compact diagnostic exposure first. Error
  // pressure only expands work after there is recorded performance evidence.
  if (input.performance === null && !input.highConfidenceWrong)
    return input.fastTrack ? "core" : "deep";
  return !input.fastTrack ||
    input.highConfidenceWrong ||
    input.errorPressure >= 2 ||
    input.retryRequired ||
    (input.performance !== null && input.performance < 0.8)
    ? "deep"
    : "core";
}
export function updateMastery(input: {
  state: MasteryState;
  performance: number;
  kind: "recognition" | "production";
  confidence: number;
  offsets: readonly number[];
  now: Date;
  timeZone?: string;
  threshold?: number;
  retryRequired?: boolean;
}) {
  const { state, now } = input;
  const threshold = Math.max(0.8, input.threshold ?? 0.8);
  const passed = input.performance >= threshold && !input.retryRequired;
  const highConfidenceWrong = !passed && input.confidence >= 3;
  const differentDay = Boolean(
    state.last_attempt_at &&
    dayKey(new Date(state.last_attempt_at), input.timeZone) !==
      dayKey(now, input.timeZone),
  );
  const weight = input.kind === "production" ? 0.6 : 0.25;
  let mastery = state.mastery_score * (1 - weight) + input.performance * weight;
  // A valid independent production pass enables compact early review even when an
  // MCQ preceded it. Long-term stability still needs later days of evidence.
  if (!state.first_mastered_at && input.kind === "production" && passed)
    mastery = Math.max(
      mastery,
      Math.min(0.84, Math.max(threshold, input.performance * 0.88)),
    );
  if (input.kind === "recognition")
    mastery = Math.min(Math.max(state.mastery_score, 0.72), mastery);
  if (passed && differentDay && input.kind === "production")
    mastery = Math.min(1, mastery + 0.06);
  if (highConfidenceWrong) mastery = Math.max(0, mastery - 0.08);
  mastery = Math.round(Math.min(1, Math.max(0, mastery)) * 10000) / 10000;
  const schedule = scheduleReview({
    offsets: input.offsets,
    step: state.current_review_step ?? 0,
    success: passed,
    highConfidenceWrong,
    now,
    lastReviewAt: state.last_review_at,
    nextReviewAt: state.next_review_at,
    timeZone: input.timeZone,
  });
  const mastered = mastery >= threshold && passed;
  return {
    state: {
      mastery_score: mastery,
      status: mastered
        ? "mastered"
        : state.first_mastered_at
          ? "review"
          : "learning",
      confidence_score: input.confidence / 4,
      attempts_count: state.attempts_count + 1,
      correct_count: state.correct_count + Number(passed),
      streak_correct: passed
        ? state.streak_correct + Number(differentDay || !state.last_attempt_at)
        : 0,
      first_seen_at: state.first_seen_at ?? now.toISOString(),
      first_unlocked_at: state.first_unlocked_at ?? now.toISOString(),
      first_mastered_at:
        state.first_mastered_at ?? (mastered ? now.toISOString() : null),
      last_attempt_at: now.toISOString(),
      last_review_at: schedule.isReview
        ? now.toISOString()
        : state.last_review_at,
      next_review_at: schedule.nextReviewAt,
      current_review_step: schedule.step,
      interval_days: schedule.intervalDays,
    },
    isReview: schedule.isReview,
    highConfidenceWrong,
    errorPriority: passed ? 0 : highConfidenceWrong ? 3 : 2,
    depth: adaptiveDepth({
      fastTrack: true,
      performance: input.performance,
      highConfidenceWrong,
      errorPressure: 0,
      retryRequired: input.retryRequired,
    }),
  };
}
export function reinforcementExposure(strength: number) {
  return {
    exposureBonus: Math.min(0.02, Math.max(0, strength) * 0.02),
    countsAsReview: false as const,
  };
}
