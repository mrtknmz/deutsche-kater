import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { R19Markdown } from "@/components/r19-markdown";
import { R19Diagram } from "@/components/r19-diagram";
import { normalizedSourceText, sourceText } from "@/lib/r19/text";
import type { R19Node, R19Diagram as Diagram } from "@/lib/r19/types";

const corpus = JSON.parse(readFileSync("content/r19/corpus.json", "utf8")) as {
  topics: { id: string; anchor: string; nodes: R19Node[] }[];
  diagrams: Diagram[];
};
const goals = JSON.parse(
  readFileSync("content/r19/r19_learning_objectives.json", "utf8"),
) as { topics: { code: string; anchor: string }[] };
const anchors = Object.fromEntries(goals.topics.map((t) => [t.anchor, t.code]));
function text(html: string) {
  return normalizedSourceText(
    html
      .replace(/<\/(?:p|li|th|td|h[1-6]|figcaption)>/g, " ")
      .replace(/<br\s*\/?>/g, " ")
      .replace(/<[^>]*>/g, "")
      .replaceAll("&amp;", "&")
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&quot;", '"')
      .replaceAll("&#x27;", "'")
      .replaceAll("&#39;", "'"),
  );
}
function tableCells(node: unknown): number {
  if (!node || typeof node !== "object") return 0;
  const entry = node as { type?: string; children?: unknown[] };
  if (entry.type === "tableCell") return 1;
  return (
    entry.children?.reduce<number>(
      (sum, child) => sum + tableCells(child),
      0,
    ) ?? 0
  );
}
describe("Complete R19 reader rendering", () => {
  it("retains the visible text of every source node and every table cell", () => {
    let tables = 0,
      nodes = 0;
    for (const topic of corpus.topics)
      for (const node of topic.nodes) {
        const html = renderToStaticMarkup(
          createElement(R19Markdown, { anchors, markdown: node.markdown }),
        );
        const expected = normalizedSourceText(sourceText(node.tree));
        if (expected) expect(text(html), node.id).toContain(expected);
        tables += (html.match(/<table>/g) ?? []).length;
        if (node.kind === "table")
          expect((html.match(/<(?:th|td)\b/g) ?? []).length, node.id).toBe(
            tableCells(node.tree),
          );
        nodes++;
      }
    expect(nodes).toBe(2337);
    expect(tables).toBe(58);
  });
  it("renders every final diagram label/caption and preserves its source anchor", () => {
    expect(corpus.diagrams).toHaveLength(6);
    for (const diagram of corpus.diagrams) {
      const html = renderToStaticMarkup(createElement(R19Diagram, { diagram }));
      expect(html).toContain(`id="${diagram.anchor}"`);
      for (const value of [diagram.title, ...diagram.labels, diagram.caption])
        expect(text(html)).toContain(normalizedSourceText(value));
    }
  });
  it("resolves all seven source cross-references to the matching live lesson", () => {
    let count = 0;
    for (const topic of corpus.topics)
      for (const node of topic.nodes) {
        const matches = [...node.markdown.matchAll(/\]\((#[^)]+)\)/g)];
        if (!matches.length) continue;
        const html = renderToStaticMarkup(
          createElement(R19Markdown, { anchors, markdown: node.markdown }),
        );
        for (const [, href] of matches) {
          if (!href) throw new Error("Missing source link target");
          expect(anchors[href.slice(1)]).toBeTruthy();
          expect(html).toContain(`/learn/${anchors[href.slice(1)]}${href}`);
          count++;
        }
      }
    expect(count).toBe(7);
  });
});
