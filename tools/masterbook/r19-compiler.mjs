import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";

const here = dirname(fileURLToPath(import.meta.url));
const project = resolve(here, "../..");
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

function visit(node, callback) {
  callback(node);
  for (const child of node.children ?? []) visit(child, callback);
}

export const activeR19Source = Object.freeze({
  sourceRoot: resolve(
    project,
    "../deutsch quell/output/r19-editorial-review-2026-11-22-p66",
  ),
  lockPath: join(here, "r19-editorial-lock.json"),
});
export const initialR19Source = Object.freeze({
  sourceRoot: resolve(
    project,
    "../deutsch quell/output/r19-final-proof-2026-10-23",
  ),
  lockPath: join(here, "r19-lock.json"),
});

export async function buildCorpus({ sourceRoot, lockPath } = {}) {
  sourceRoot = resolve(sourceRoot ?? activeR19Source.sourceRoot);
  const lock = JSON.parse(
    await readFile(lockPath ?? activeR19Source.lockPath, "utf8"),
  );
  const inputs = {};
  for (const [name, expected] of Object.entries(lock.files)) {
    const path =
      name === "pdf"
        ? resolve(sourceRoot, lock.pdf_relative_path)
        : join(sourceRoot, name);
    const bytes = await readFile(path);
    const actual = sha256(bytes);
    if (actual !== expected) throw Error(`R19 source hash mismatch: ${name}`);
    inputs[name] = { sha256: actual, bytes: bytes.length };
  }
  const load = async (name) =>
    JSON.parse(await readFile(join(sourceRoot, name), "utf8"));
  const [book, architecture, pages] = await Promise.all([
    load("book.json"),
    load("architecture_build.json"),
    load("heading_pages.json"),
  ]);
  if (book.edition !== "R19")
    throw Error("Only the locked R19 edition is accepted");
  const byAnchor = new Map(book.blocks.map((block) => [block.anchor, block]));
  if (
    byAnchor.size !== 183 ||
    book.blocks.length !== 183 ||
    architecture.chapters.length !== 16
  )
    throw Error("R19 source hierarchy is incomplete or duplicated");
  const diagrams = JSON.parse(
    execFileSync("python3", [join(here, "r19-diagrams.py"), sourceRoot], {
      encoding: "utf8",
    }),
  );
  const seen = new Set();
  const topics = [];
  const chapters = [];
  for (const [chapterIndex, chapter] of architecture.chapters.entries()) {
    const number = chapterIndex + 1;
    const chapterId = `r19-c${String(number).padStart(2, "0")}`;
    const topicIds = [];
    for (const anchor of chapter.blocks) {
      if (seen.has(anchor) || !byAnchor.has(anchor))
        throw Error(`Invalid topic: ${anchor}`);
      seen.add(anchor);
      const block = byAnchor.get(anchor);
      const order = topics.length + 1;
      const id = `r19-t${String(order).padStart(3, "0")}`;
      const { nodes, trailing } = compileTopic(block.body, id);
      const diagram = diagrams.find((d) => d.anchor === anchor);
      if (diagram) {
        const host =
          diagram.kind === "sentence_bracket"
            ? nodes.find(
                (n) =>
                  n.kind === "paragraph" &&
                  n.markdown.includes("fiil parantezi"),
              )
            : nodes[0];
        if (!host || host.kind !== "paragraph")
          throw Error(`Diagram lacks explanatory opening: ${anchor}`);
        diagram.after_node_id = host.id;
        diagram.topic_id = id;
      }
      const titles = architecture.topic_titles[anchor] ?? {};
      topics.push({
        id,
        code: `R19-T-${String(order).padStart(3, "0")}`,
        anchor,
        chapter_id: chapterId,
        order,
        title: titles.tr ?? block.title,
        de_title: titles.de ?? block.de_title,
        pdf_page_start: pages[anchor],
        body_markdown: block.body,
        body_sha256: sha256(block.body),
        nodes,
        trailing,
      });
      topicIds.push(id);
    }
    chapters.push({
      id: chapterId,
      order: number,
      title: chapter.tr_title ?? chapter.title,
      de_title: chapter.de_title,
      pdf_page_start: pages[`chapter_${number}`],
      pdf_page_end:
        (pages[number === 16 ? "index" : `chapter_${number + 1}`] ?? 0) - 1,
      topic_ids: topicIds,
    });
  }
  if (seen.size !== byAnchor.size || diagrams.some((d) => !d.after_node_id))
    throw Error("Topics or diagrams were left unmapped");
  const nodeKinds = {};
  let logicalTables = 0,
    logicalCells = 0;
  for (const topic of topics) {
    for (const node of topic.nodes) {
      nodeKinds[node.kind] = (nodeKinds[node.kind] ?? 0) + 1;
      visit(node.tree, (n) => {
        if (n.type === "table") logicalTables++;
        if (n.type === "tableCell") logicalCells++;
      });
    }
  }
  const corpus = {
    schema_version: 1,
    edition: "R19",
    source_pdf_sha256: lock.files.pdf,
    chapters,
    topics,
    diagrams,
    index: architecture.german_index.map((entry) => ({
      term: entry.term,
      topic_ids: entry.anchors
        .map((a) => topics.find((t) => t.anchor === a)?.id)
        .filter(Boolean),
    })),
  };
  if (corpus.index.some((entry) => entry.topic_ids.length === 0))
    throw Error("An index term lost all its topic links");
  return {
    corpus,
    inventory: {
      edition: "R19",
      inputs,
      chapters: chapters.length,
      topics: topics.length,
      body_characters: topics.reduce((n, t) => n + t.body_markdown.length, 0),
      nodes: topics.reduce((n, t) => n + t.nodes.length, 0),
      node_kinds: nodeKinds,
      diagrams: diagrams.length,
      logical_tables: logicalTables,
      logical_table_cells: logicalCells,
      source_round_trip_passed: topics.length,
      objective_count: null,
      objective_count_note:
        "Learning objectives will be authored from R19; neither 310 nor 183 is the prescribed objective count.",
    },
  };
}

async function main() {
  const args = process.argv.slice(2);
  const value = (key) =>
    args.includes(key) ? args[args.indexOf(key) + 1] : undefined;
  const { corpus, inventory } = await buildCorpus({
    sourceRoot: value("--source-root"),
  });
  const output = resolve(
    value("--output") ?? join(project, "content/r19/corpus.json"),
  );
  await mkdir(dirname(output), { recursive: true });
  const json = JSON.stringify(corpus, null, 2) + "\n";
  await writeFile(output, json);
  const report = {
    ...inventory,
    corpus_sha256: sha256(json),
    corpus_bytes: Buffer.byteLength(json),
  };
  const reportPath = join(project, "artifacts/r19/P1/source_preservation.json");
  await mkdir(dirname(reportPath), { recursive: true });
  await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n");
  console.log(
    JSON.stringify({ status: "PASS", ...report, inputs: undefined }, null, 2),
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
