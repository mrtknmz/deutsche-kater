import type { R19Diagram as Diagram } from "@/lib/r19/types";
import { diagramCells } from "@/lib/r19/diagram-cells";

export function R19Diagram({ diagram }: { diagram: Diagram }) {
  const cells = diagramCells(diagram);
  return (
    <figure
      id={diagram.anchor}
      className={`r19-diagram r19-diagram-${diagram.kind}`}
      data-r19-source={`diagram:${diagram.anchor}`}
    >
      <h3>{diagram.title}</h3>
      <ol className="r19-diagram-cells">
        {cells.map((cell, i) => (
          <li key={i}>
            <span>{cell.label}</span>
            <strong>{cell.value}</strong>
          </li>
        ))}
      </ol>
      <figcaption>{diagram.caption}</figcaption>
    </figure>
  );
}
