import type { R19Diagram } from "./types";

export function diagramCells(diagram: R19Diagram) {
  const split = diagram.kind === "location_goal" || diagram.kind === "timeline";
  const count = diagram.labels.length / 2;
  return Array.from({ length: count }, (_, i) => ({
    label: diagram.labels[split ? i : i * 2],
    value: diagram.labels[split ? i + count : i * 2 + 1],
  }));
}
