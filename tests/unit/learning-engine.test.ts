import { describe, expect, it } from "vitest";
import {
  scheduleReview,
  REVIEW_PROFILES,
  dayKey,
} from "@/lib/learning-engine/schedule";
import {
  updateMastery,
  adaptiveDepth,
  rubricPerformance,
  reinforcementExposure,
  type MasteryState,
} from "@/lib/learning-engine/mastery";
import {
  evaluateEligibility,
  type PriorState,
} from "@/lib/learning-engine/eligibility";
import {
  buildDailyPlan,
  type PlanCandidate,
} from "@/lib/learning-engine/planner";
import { goetheReadiness } from "@/lib/learning-engine/readiness";
import type { Grade } from "@/lib/validation/inputs";
const now = new Date("2026-09-10T12:00:00Z");
const state: MasteryState = {
  status: "learning",
  mastery_score: 0,
  attempts_count: 0,
  correct_count: 0,
  streak_correct: 0,
  first_seen_at: null,
  first_unlocked_at: null,
  first_mastered_at: null,
  last_attempt_at: null,
  last_review_at: null,
  next_review_at: null,
  current_review_step: 0,
  updated_at: now.toISOString(),
};
const prior: PriorState = {
  mastery: 0,
  status: "not_started",
  firstUnlockedAt: null,
  firstMasteredAt: null,
};
describe("deterministic eligibility", () => {
  it("only HARD locks, even when advisory relations are weak", () => {
    expect(
      evaluateEligibility(prior, [
        { type: "SEQUENCING", state: prior },
        { type: "REINFORCES", state: prior },
      ]),
    ).toBe("OPEN");
    expect(evaluateEligibility(prior, [{ type: "HARD", state: prior }])).toBe(
      "LOCKED",
    );
  });
  it.each(["firstUnlockedAt", "firstMasteredAt"] as const)(
    "%s preserves durable access after decay",
    (key) =>
      expect(
        evaluateEligibility({ ...prior, [key]: now.toISOString() }, [
          { type: "HARD", state: prior },
        ]),
      ).toBe("OPEN_WITH_REVIEW"),
  );
  it("never locks diagnostic Goethe/FSP objectives", () =>
    expect(
      evaluateEligibility(prior, [{ type: "HARD", state: prior }], true),
    ).toBe("OPEN"));
  it("does not use REINFORCES to satisfy a hard prerequisite", () =>
    expect(
      evaluateEligibility(prior, [
        { type: "HARD", state: prior },
        {
          type: "REINFORCES",
          state: { ...prior, mastery: 1, status: "mastered" },
        },
      ]),
    ).toBe("LOCKED"));
});
describe("explicit review profiles", () => {
  it("matches all 25 frozen offsets", () => {
    expect(Object.values(REVIEW_PROFILES).flat()).toHaveLength(25);
    expect(REVIEW_PROFILES["R-GRAM"]).toEqual([1, 3, 7, 14, 30, 60]);
    expect(REVIEW_PROFILES["R-LEX"]).toEqual([1, 3, 7, 14, 30, 60]);
    expect(REVIEW_PROFILES["R-SKILL"]).toEqual([1, 7, 14, 30]);
    expect(REVIEW_PROFILES["R-EXAM"]).toEqual([3, 10, 21, 45]);
    expect(REVIEW_PROFILES["R-FSP"]).toEqual([1, 3, 7, 14, 30]);
  });
  for (const [code, offsets] of Object.entries(REVIEW_PROFILES))
    it(`${code} reaches each seeded day without cumulative drift`, () => {
      let previous: string | null = null;
      let next: string | null = null;
      let step = 0;
      let date = now;
      for (const offset of offsets) {
        const r = scheduleReview({
          offsets,
          step,
          success: true,
          highConfidenceWrong: false,
          now: date,
          lastReviewAt: previous,
          nextReviewAt: next,
        });
        expect(new Date(r.nextReviewAt).getTime()).toBe(
          now.getTime() + offset * 86400000,
        );
        previous = date.toISOString();
        next = r.nextReviewAt;
        step = r.step;
        date = new Date(next);
      }
    });
  it("same-day repeated success does not advance review", () => {
    const next = "2026-09-13T12:00:00Z";
    expect(
      scheduleReview({
        offsets: REVIEW_PROFILES["R-GRAM"],
        step: 1,
        success: true,
        highConfidenceWrong: false,
        now,
        lastReviewAt: now.toISOString(),
        nextReviewAt: next,
      }),
    ).toMatchObject({ step: 1, nextReviewAt: next, isReview: false });
  });
  it("high-confidence wrong schedules retrieval within six hours", () => {
    const r = scheduleReview({
      offsets: REVIEW_PROFILES["R-GRAM"],
      step: 5,
      success: false,
      highConfidenceWrong: true,
      now,
      lastReviewAt: now.toISOString(),
      nextReviewAt: null,
    });
    expect(Date.parse(r.nextReviewAt) - now.getTime()).toBe(6 * 3600000);
    expect(r.step).toBe(0);
  });
  it("uses learner-local days around UTC midnight", () =>
    expect(dayKey(new Date("2026-09-10T22:00:00Z"))).toBe("2026-09-11"));
  it("reinforcement is exposure only", () =>
    expect(reinforcementExposure(100)).toEqual({
      exposureBonus: 0.02,
      countsAsReview: false,
    }));
});
describe("mastery evidence and adaptive depth", () => {
  const update = (extra: Partial<Parameters<typeof updateMastery>[0]> = {}) =>
    updateMastery({
      state,
      performance: 1,
      kind: "production",
      confidence: 2,
      offsets: REVIEW_PROFILES["R-GRAM"],
      now,
      ...extra,
    });
  it("production matters more than recognition", () =>
    expect(update().state.mastery_score).toBeGreaterThan(
      update({ kind: "recognition" }).state.mastery_score,
    ));
  it("a strong Core Review production after an MCQ can pass without a long loop", () => {
    const result = update({
      state: { ...state, attempts_count: 1, mastery_score: 0.25 },
      performance: 0.85,
    });
    expect(result.state.status).toBe("mastered");
    expect(result.state.first_seen_at).toBe(now.toISOString());
    expect(result.state.next_review_at).toBeTruthy();
  });
  it("recognition alone cannot promote an unseen target to mastery", () =>
    expect(update({ kind: "recognition" }).state.status).not.toBe("mastered"));
  it("high-confidence errors deepen practice and preserve historical mastery", () => {
    const historical = "2026-09-01T10:00:00Z";
    const r = update({
      state: {
        ...state,
        mastery_score: 0.9,
        attempts_count: 4,
        first_mastered_at: historical,
      },
      performance: 0,
      confidence: 4,
    });
    expect(r.depth).toBe("deep");
    expect(r.errorPriority).toBe(3);
    expect(r.state.first_mastered_at).toBe(historical);
    expect(r.state.status).toBe("review");
  });
  it("different days add stability evidence, same-day retries do not inflate streak", () => {
    const s = {
      ...state,
      mastery_score: 0.85,
      attempts_count: 3,
      first_mastered_at: now.toISOString(),
      streak_correct: 1,
    };
    const earlier = update({
      state: { ...s, last_attempt_at: "2026-09-09T12:00:00Z" },
    });
    const same = update({
      state: { ...s, last_attempt_at: now.toISOString() },
    });
    expect(earlier.state.mastery_score).toBeGreaterThan(
      same.state.mastery_score,
    );
    expect(same.state.streak_correct).toBe(1);
  });
  it.each([
    {
      fastTrack: false,
      performance: 1,
      highConfidenceWrong: false,
      errorPressure: 0,
    },
    {
      fastTrack: true,
      performance: 0.5,
      highConfidenceWrong: false,
      errorPressure: 0,
    },
    {
      fastTrack: true,
      performance: 1,
      highConfidenceWrong: true,
      errorPressure: 0,
    },
    {
      fastTrack: true,
      performance: 1,
      highConfidenceWrong: false,
      errorPressure: 2,
    },
    {
      fastTrack: true,
      performance: 1,
      highConfidenceWrong: false,
      errorPressure: 0,
      retryRequired: true,
    },
  ])("expands weak/uncertain work: %j", (input) =>
    expect(adaptiveDepth(input)).toBe("deep"),
  );
  it("keeps unseen targets visible in Core Review", () =>
    expect(
      adaptiveDepth({
        fastTrack: true,
        performance: null,
        highConfidenceWrong: false,
        errorPressure: 0,
      }),
    ).toBe("core"));
  it("rejects invented or incomplete rubric scores", () => {
    const g: Grade = {
      overallResult: "strong",
      criterionScores: [{ code: "fake", score: 100, evidence: "sentence" }],
      errors: [],
      explanationTr: "Gerekçe burada açıklanır.",
      retryRequired: false,
      retryTask: "Bir örnek daha yaz.",
    };
    expect(() => rubricPerformance(g, [{ code: "C1", maxScore: 1 }])).toThrow();
  });
  it("bounds insufficient evidence despite a model's numeric opinion", () => {
    const g: Grade = {
      overallResult: "insufficient_evidence",
      criterionScores: [{ code: "C1", score: 100, evidence: "No audio" }],
      errors: [],
      explanationTr: "Ses kanıtı olmadığı için ölçülemiyor.",
      retryRequired: false,
      retryTask: "Sesle yeniden dene.",
    };
    expect(rubricPerformance(g, [{ code: "C1", maxScore: 1 }])).toBe(0.4);
  });
});
describe("daily planning and readiness", () => {
  const candidates = (
    kind: PlanCandidate["kind"],
    count: number,
    minutes: number,
  ) =>
    Array.from({ length: count }, (_, i) => ({
      id: String(i),
      topicCode: String(i),
      title: "Task",
      kind,
      minutes,
      rationale: "Evidence",
    }));
  it("prioritizes reviews and errors, limits new learning, never fills with invented work", () => {
    const p = buildDailyPlan({
      target: 180,
      due: candidates("review", 2, 8),
      errors: candidates("error_bank", 2, 8),
      next: candidates("learn", 30, 5),
      transfer: candidates("grammar_production", 3, 10),
      assessments: [],
    });
    expect(p.items[0]?.kind).toBe("review");
    expect(p.items[2]?.kind).toBe("error_bank");
    expect(
      p.items
        .filter((i) => i.kind === "learn")
        .reduce((s, i) => s + i.minutes, 0),
    ).toBeLessThanOrEqual(72);
    expect(p.plannedMinutes).toBeLessThan(180);
  });
  it("cannot exceed a short daily target", () => {
    const p = buildDailyPlan({
      target: 10,
      due: candidates("review", 5, 8),
      errors: [],
      next: [],
      transfer: [],
      assessments: [],
    });
    expect(p.plannedMinutes).toBe(8);
  });
  it("60 percent passes officially but does not establish readiness", () =>
    expect(
      goetheReadiness([{ date: "2026-09-10", percent: 60, timed: true }]),
    ).toMatchObject({ passed: true, stable: false }));
  it("same-day repetition and untimed work do not establish stable readiness", () =>
    expect(
      goetheReadiness([
        { date: "2026-09-10T10:00", percent: 90, timed: true },
        { date: "2026-09-10T12:00", percent: 92, timed: true },
        { date: "2026-09-09", percent: 99, timed: false },
      ]).stable,
    ).toBe(false));
  it("two separate timed days at 75 or above establish readiness", () =>
    expect(
      goetheReadiness([
        { date: "2026-09-10", percent: 75, timed: true },
        { date: "2026-09-09", percent: 80, timed: true },
      ]).stable,
    ).toBe(true));
});
