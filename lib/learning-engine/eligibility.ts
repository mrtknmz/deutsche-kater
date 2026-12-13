export type Eligibility = "OPEN" | "OPEN_WITH_REVIEW" | "LOCKED" | "MASTERED";
export type PriorState = {
  mastery: number;
  status: string;
  firstUnlockedAt: string | null;
  firstMasteredAt: string | null;
};
export type Dependency = {
  type: "HARD" | "SEQUENCING" | "REINFORCES";
  state: PriorState;
};
/** Reference implementation for regression tests. Runtime eligibility is the DB RPC. */
export function evaluateEligibility(
  own: PriorState,
  dependencies: Dependency[],
  diagnostic = false,
  threshold = 0.8,
): Eligibility {
  if (own.status === "mastered" && own.mastery >= threshold) return "MASTERED";
  const hard = diagnostic ? [] : dependencies.filter((d) => d.type === "HARD");
  const durable = Boolean(
    own.firstUnlockedAt || own.firstMasteredAt || own.status === "mastered",
  );
  const blockers = hard.filter(
    (d) =>
      !d.state.firstMasteredAt &&
      d.state.status !== "mastered" &&
      d.state.mastery < threshold,
  );
  if (!durable && blockers.length) return "LOCKED";
  const weak = hard.some((d) => d.state.mastery < threshold);
  if (weak || (own.firstMasteredAt && own.mastery < threshold))
    return "OPEN_WITH_REVIEW";
  return "OPEN";
}
