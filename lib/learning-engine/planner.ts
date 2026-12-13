export type PlanCandidate = {
  id: string;
  topicCode: string;
  title: string;
  kind:
    | "review"
    | "error_bank"
    | "learn"
    | "grammar_production"
    | "exam"
    | "fsp_roleplay";
  minutes: number;
  rationale: string;
};
export function buildDailyPlan(input: {
  target: number;
  due: PlanCandidate[];
  errors: PlanCandidate[];
  next: PlanCandidate[];
  transfer: PlanCandidate[];
  assessments: PlanCandidate[];
}) {
  const target = Math.max(10, Math.min(720, input.target));
  const result: PlanCandidate[] = [];
  const used = new Set<string>();
  let spent = 0;
  let newMinutes = 0;
  for (const item of [
    ...input.due,
    ...input.errors,
    ...input.next,
    ...input.transfer,
    ...input.assessments,
  ]) {
    const key = `${item.kind}:${item.id}`;
    if (used.has(key) || item.minutes <= 0 || spent + item.minutes > target)
      continue;
    if (
      item.kind === "learn" &&
      newMinutes + item.minutes > Math.max(5, Math.floor(target * 0.4))
    )
      continue;
    result.push(item);
    used.add(key);
    spent += item.minutes;
    if (item.kind === "learn") newMinutes += item.minutes;
  }
  return {
    items: result,
    target,
    plannedMinutes: spent,
    remainingMinutes: Math.max(0, target - spent),
  };
}
