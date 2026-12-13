import type { R19ReaderCatalog, R19Topic } from "@/lib/r19/types";
import { R19Markdown } from "./r19-markdown";
import { R19Diagram } from "./r19-diagram";
export function R19Reader({
  topic,
  catalog,
}: {
  topic: R19Topic;
  catalog: R19ReaderCatalog;
}) {
  const anchors = Object.fromEntries(
    catalog.topics.map((t) => [t.anchor, t.code]),
  );
  return (
    <article className="r19-book" aria-label={topic.title} id={topic.id}>
      {!topic.diagrams.some((d) => d.anchor === topic.anchor) && (
        <span id={topic.anchor} />
      )}
      {topic.nodes.map((node) => (
        <div
          className={`r19-source-block r19-source-${node.kind}`}
          key={node.id}
        >
          <section id={node.id} className="r19-node" data-r19-source={node.id}>
            <R19Markdown anchors={anchors} markdown={node.markdown} />
          </section>
          {topic.diagrams
            .filter((d) => d.after_node_id === node.id)
            .map((d) => (
              <R19Diagram key={d.anchor} diagram={d} />
            ))}
        </div>
      ))}
    </article>
  );
}
