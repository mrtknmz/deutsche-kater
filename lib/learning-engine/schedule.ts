export const REVIEW_PROFILES = {
  "R-GRAM": [1, 3, 7, 14, 30, 60],
  "R-LEX": [1, 3, 7, 14, 30, 60],
  "R-SKILL": [1, 7, 14, 30],
  "R-EXAM": [3, 10, 21, 45],
  "R-FSP": [1, 3, 7, 14, 30],
} as const;
export type ReviewProfile = keyof typeof REVIEW_PROFILES;
export function dayKey(date: Date, timeZone = "Europe/Istanbul"): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
export function scheduleReview(input: {
  offsets: readonly number[];
  step: number;
  success: boolean;
  highConfidenceWrong: boolean;
  now: Date;
  lastReviewAt: string | null;
  nextReviewAt: string | null;
  timeZone?: string;
}): {
  step: number;
  intervalDays: number;
  nextReviewAt: string;
  isReview: boolean;
} {
  const { offsets, now } = input;
  if (
    !offsets.length ||
    offsets.some((d, i) => d < 1 || (i > 0 && d <= offsets[i - 1]!))
  )
    throw new Error("Invalid seeded review profile");
  const sameDay =
    input.lastReviewAt &&
    dayKey(new Date(input.lastReviewAt), input.timeZone) ===
      dayKey(now, input.timeZone);
  const due =
    !input.nextReviewAt ||
    new Date(input.nextReviewAt).getTime() <= now.getTime();
  const initial = !input.lastReviewAt;
  const isReview = Boolean(initial || (due && !sameDay));
  if (!input.success) {
    const delay = input.highConfidenceWrong ? 6 * 60 * 60 * 1000 : 86400000;
    return {
      step: 0,
      intervalDays: input.highConfidenceWrong ? 0 : 1,
      nextReviewAt: new Date(now.getTime() + delay).toISOString(),
      isReview,
    };
  }
  if (!isReview && input.nextReviewAt)
    return {
      step: input.step,
      intervalDays: Math.max(
        0,
        Math.ceil(
          (new Date(input.nextReviewAt).getTime() - now.getTime()) / 86400000,
        ),
      ),
      nextReviewAt: input.nextReviewAt,
      isReview: false,
    };
  const step = initial ? 0 : Math.min(input.step + 1, offsets.length - 1);
  const intervalDays =
    step === 0
      ? offsets[0]!
      : input.step >= offsets.length - 1
        ? offsets.at(-1)!
        : offsets[step]! - offsets[step - 1]!;
  return {
    step,
    intervalDays,
    nextReviewAt: new Date(
      now.getTime() + intervalDays * 86400000,
    ).toISOString(),
    isReview,
  };
}
