import { diagramCells } from "./diagram-cells";
import { normalizedSourceText, sourceText } from "./text";
import type { R19Topic } from "./types";

type Lesson = Pick<
  R19Topic,
  "id" | "title" | "de_title" | "nodes" | "diagrams"
>;
type TextBlock = { anchor: string; text: string; section?: string };
type Fragment = { anchor: string; text: string };
export type NarrationPart = {
  label: string;
  text: string;
  fragments: Fragment[];
};

export const narrationPartLimit = 720;
export const narrationRecipe = "r19-lesson-body-bilingual-v2";
const sentenceBreaker = new Intl.Segmenter("tr", { granularity: "sentence" });
const spoken = /[\p{L}\p{N}]/u;

function cellsInTable(tree: unknown) {
  const root = tree as { children?: { children?: unknown[] }[] };
  return (root.children ?? []).map((row) =>
    (row.children ?? [])
      .map((cell) => normalizedSourceText(sourceText(cell)))
      .filter(Boolean)
      .join("; "),
  );
}

/** Reads the visible lesson in the order in which the reader renders it. */
export function narrationBlocks(topic: Lesson): TextBlock[] {
  const blocks: TextBlock[] = [];
  const add = (anchor: string, text: string, section?: string) => {
    const clean = normalizedSourceText(text);
    if (spoken.test(clean)) blocks.push({ anchor, text: clean, section });
  };
  for (const node of topic.nodes) {
    if (node.kind === "table") {
      for (const row of cellsInTable(node.tree)) add(node.id, row);
    } else {
      const text = sourceText(node.tree);
      add(
        node.id,
        text,
        node.kind === "heading" ? normalizedSourceText(text) : undefined,
      );
    }
    for (const diagram of topic.diagrams.filter(
      (item) => item.after_node_id === node.id,
    )) {
      add(diagram.anchor, diagram.title);
      for (const { label, value } of diagramCells(diagram))
        add(diagram.anchor, [label, value].filter(Boolean).join(": "));
      add(diagram.anchor, diagram.caption);
    }
  }
  return blocks;
}

function splitAtNaturalBoundaries(text: string): string[] {
  if (text.length <= narrationPartLimit) return [text];
  const parts: string[] = [];
  let remaining = text;
  while (remaining.length > narrationPartLimit) {
    let boundary = 0;
    for (const { index, segment } of sentenceBreaker.segment(remaining)) {
      const end = index + segment.length;
      if (end > narrationPartLimit) break;
      boundary = end;
    }
    if (boundary < narrationPartLimit / 2)
      boundary = remaining.lastIndexOf(" ", narrationPartLimit);
    if (boundary < 1)
      throw new Error("R19 narration contains an unsplittable source token");
    parts.push(remaining.slice(0, boundary).trim());
    remaining = remaining.slice(boundary).trim();
  }
  if (remaining) parts.push(remaining);
  return parts;
}

const pause = (value: string) =>
  /[,.!?…]["”’)]?$/u.test(value) ? value : value + ".";

export function buildNarration(topic: Lesson): NarrationPart[] {
  const parts: NarrationPart[] = [];
  let current: NarrationPart | undefined;
  let label = topic.title;
  const flush = () => {
    if (current) parts.push(current);
    current = undefined;
  };
  for (const block of narrationBlocks(topic)) {
    if (block.section) label = block.section;
    const fragments = splitAtNaturalBoundaries(block.text);
    for (const [i, fragment] of fragments.entries()) {
      const text = i === fragments.length - 1 ? pause(fragment) : fragment;
      const joined = current ? current.text + " " + text : text;
      if (joined.length > narrationPartLimit + 1) flush();
      current ??= { label, text: "", fragments: [] };
      current.text = current.text ? current.text + " " + text : text;
      current.fragments.push({ anchor: block.anchor, text: fragment });
    }
  }
  flush();
  return parts;
}
