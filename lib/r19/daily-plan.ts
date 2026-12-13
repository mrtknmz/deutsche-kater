import type { R19Catalog } from "./types";

type Goal = R19Catalog["topics"][number]["objectives"][number];
type LearningState = { objective_id: string; status: string };
type ErrorState = {
  objective_id: string;
  occurrence_count: number;
  mastery_score: number;
  resolved_at: string | null;
};

/** R19 has no prerequisite graph. Use its active objectives and the member's
 * recorded state without asking the retired curriculum to evaluate each goal. */
export function dailyR19Goals(
  topics: R19Catalog["topics"],
  states: LearningState[],
  errors: ErrorState[],
) {
  const byCode = new Map<string, Goal>();
  for (const topic of topics)
    for (const goal of topic.objectives) byCode.set(goal.code, goal);

  const status = new Map(
    states.map((entry) => [entry.objective_id, entry.status]),
  );
  const pressure = new Map<string, number>();
  for (const entry of errors) {
    if (entry.resolved_at) continue;
    pressure.set(
      entry.objective_id,
      (pressure.get(entry.objective_id) ?? 0) +
        entry.occurrence_count * (1 - entry.mastery_score),
    );
  }
  const next = [...byCode.values()]
    .filter(
      ({ id }) => !["mastered", "suspended"].includes(status.get(id) ?? ""),
    )
    .sort(
      (a, b) =>
        (pressure.get(b.id) ?? 0) - (pressure.get(a.id) ?? 0) ||
        a.code.localeCompare(b.code, "en"),
    )
    .slice(0, 30);
  return { byCode, next };
}
