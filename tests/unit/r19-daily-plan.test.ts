import { describe, expect, it } from "vitest";
import { dailyR19Goals } from "@/lib/r19/daily-plan";
import type { R19CatalogTopic } from "@/lib/r19/types";

const goals = [1, 2, 3, 4, 5].map((n) => ({
  id: `goal-${n}`,
  code: `R19-O-00${n}`,
  title: `Ders hedefi ${n}`,
}));
const lesson = (objectives: typeof goals): R19CatalogTopic => ({
  id: "r19-t001",
  code: "R19-T-001",
  anchor: "v2",
  chapter_id: "r19-c01",
  title: "Cümlenin fiili",
  de_title: "Das Verb im Satz",
  order: 1,
  pdf_page_start: 3,
  read_at: null,
  self_assessment: null,
  objectives,
});

describe("R19 daily plan inputs", () => {
  it("ranks unresolved relevant mistakes ahead, keeps the normal lesson order, and does not remove mastered goals from due review", () => {
    const [g1, g2, g3, g4, g5] = goals as [
      (typeof goals)[number],
      (typeof goals)[number],
      (typeof goals)[number],
      (typeof goals)[number],
      (typeof goals)[number],
    ];
    const plan = dailyR19Goals(
      [lesson([g5, g2, g1, g3]), lesson([g3, g4])],
      [
        { objective_id: g2.id, status: "mastered" },
        { objective_id: g4.id, status: "suspended" },
      ],
      [
        {
          objective_id: g3.id,
          occurrence_count: 4,
          mastery_score: 0.25,
          resolved_at: null,
        },
        {
          objective_id: g5.id,
          occurrence_count: 80,
          mastery_score: 0,
          resolved_at: "2026-11-15",
        },
        {
          objective_id: "old-curriculum",
          occurrence_count: 9,
          mastery_score: 0,
          resolved_at: null,
        },
      ],
    );
    expect(plan.next.map(({ code }) => code)).toEqual([
      g3.code,
      g1.code,
      g5.code,
    ]);
    expect(plan.byCode.size).toBe(5);
    expect(plan.byCode.get(g2.code)).toBe(g2);
  });
});
