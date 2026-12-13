import { createHash } from "node:crypto";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";

const parser = unified().use(remarkParse).use(remarkGfm);
export const sha256 = (value) =>
  createHash("sha256").update(value).digest("hex");
export const plainText = (node) =>
  typeof node.value === "string"
    ? node.value
    : (node.children ?? []).map(plainText).join("");

function withoutPositions(node) {
  if (node === null || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map(withoutPositions);
  return Object.fromEntries(
    Object.entries(node)
      .filter(([key]) => key !== "position")
      .map(([key, value]) => [
        key,
        value !== null && typeof value === "object"
          ? withoutPositions(value)
          : value,
      ]),
  );
}

/** Keep source spans, including gaps, so no punctuation can disappear silently. */
export function compileTopic(body, topicId) {
  const tree = parser.parse(body);
  let end = 0;
  const nodes = tree.children.map((node, index) => {
    const start = node.position.start.offset;
    const nextEnd = node.position.end.offset;
    if (start < end || nextEnd > body.length)
      throw Error("Invalid source span");
    const leading = body.slice(end, start);
    if (leading.trim()) throw Error("Unparsed non-whitespace source content");
    end = nextEnd;
    return {
      id: `${topicId}-n${String(index + 1).padStart(3, "0")}`,
      order: index + 1,
      kind: node.type,
      source_start: start,
      source_end: nextEnd,
      leading,
      markdown: body.slice(start, nextEnd),
      source_sha256: sha256(body.slice(start, nextEnd)),
      tree: withoutPositions(node),
    };
  });
  const trailing = body.slice(end);
  if (trailing.trim()) throw Error("Unparsed source tail");
  const reconstructed =
    nodes.map((n) => n.leading + n.markdown).join("") + trailing;
  if (reconstructed !== body) throw Error("Source round-trip failed");
  return { nodes, trailing };
}
