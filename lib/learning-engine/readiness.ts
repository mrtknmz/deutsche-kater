export const GOETHE_PASS = 60;
export const GOETHE_READINESS = 75;
export function goetheReadiness(
  attempts: { percent: number; date: string; timed: boolean }[],
) {
  const timed = attempts
    .filter((a) => a.timed)
    .sort((a, b) => b.date.localeCompare(a.date));
  const uniqueDays = [
    ...new Map(
      timed.map((a) => [a.date.slice(0, 10), a] as const).reverse(),
    ).values(),
  ]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 3);
  return {
    passed: (timed[0]?.percent ?? -1) >= GOETHE_PASS,
    stable:
      uniqueDays.length >= 2 &&
      uniqueDays.every((a) => a.percent >= GOETHE_READINESS),
    latest: timed[0]?.percent ?? null,
    samples: uniqueDays.length,
  };
}
