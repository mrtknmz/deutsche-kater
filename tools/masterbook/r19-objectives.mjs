import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const project = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const digest = (text) => createHash("sha256").update(text).digest("hex");

export function validateAuthoring(corpus, authoring) {
  if (corpus.edition !== "R19" || authoring.edition !== "R19")
    throw Error("R19 editions are required");
  const topics = new Map(corpus.topics.map((topic) => [topic.id, topic]));
  const nodes = new Map(
    corpus.topics.flatMap((topic) =>
      topic.nodes.map((node) => [node.id, node]),
    ),
  );
  const reviewed = new Set(authoring.reviewed_topic_ids);
  if (reviewed.size !== authoring.reviewed_topic_ids.length)
    throw Error("Repeated reviewed topic");
  const goals = new Map();
  for (const goal of authoring.goals) {
    if (goals.has(goal.key)) throw Error(`Repeated goal key: ${goal.key}`);
    for (const field of [
      "key",
      "title",
      "outcome",
      "scope",
      "success_criterion",
    ])
      if (typeof goal[field] !== "string" || !goal[field].trim())
        throw Error(`Missing goal field: ${goal.key}.${field}`);
    if (!goal.evidence?.length)
      throw Error(`Goal has no source evidence: ${goal.key}`);
    for (const evidence of goal.evidence) {
      const node = nodes.get(evidence.node_id);
      if (
        !node ||
        !evidence.quote?.trim() ||
        !node.markdown.includes(evidence.quote)
      )
        throw Error(
          `Unsupported source quotation: ${goal.key} / ${evidence.node_id}`,
        );
    }
    goals.set(goal.key, goal);
  }
  const covered = new Set();
  const usedGoals = new Set();
  const rows = [];
  for (const id of reviewed) {
    const topic = topics.get(id);
    if (!topic) throw Error(`Unknown reviewed topic: ${id}`);
    for (const node of topic.nodes) {
      if (node.kind === "heading" || node.kind === "thematicBreak") continue;
      const keys = authoring.node_bindings[node.id];
      if (!keys?.length) throw Error(`Unmapped teaching node: ${node.id}`);
      if (new Set(keys).size !== keys.length)
        throw Error(`Duplicate binding: ${node.id}`);
      for (const key of keys) {
        if (!goals.has(key)) throw Error(`Unknown goal binding: ${key}`);
        usedGoals.add(key);
        rows.push({
          topic_id: id,
          node_id: node.id,
          source_sha256: node.source_sha256,
          goal_key: key,
        });
      }
      covered.add(node.id);
    }
  }
  for (const id of Object.keys(authoring.node_bindings))
    if (!covered.has(id))
      throw Error(`Binding outside reviewed teaching scope: ${id}`);
  if (usedGoals.size !== goals.size)
    throw Error("An authored goal has no teaching-node binding");
  for (const goal of goals.values()) {
    for (const evidence of goal.evidence) {
      if (
        !covered.has(evidence.node_id) ||
        !authoring.node_bindings[evidence.node_id]?.includes(goal.key)
      )
        throw Error(`Evidence is outside mapped review scope: ${goal.key}`);
    }
  }
  const complete =
    reviewed.size === topics.size && authoring.status === "complete";
  if (authoring.status === "complete" && !complete)
    throw Error("Partial coverage cannot be marked complete");
  return {
    edition: "R19",
    goals_authored: goals.size,
    topics_reviewed: reviewed.size,
    topics_total: topics.size,
    teaching_nodes_mapped: covered.size,
    publishable: complete,
    validation_scope:
      "Source references and coverage structure; not independent pedagogical review or assessment proof.",
    rows,
  };
}

async function main() {
  const corpusText = await readFile(
    join(project, "content/r19/corpus.json"),
    "utf8",
  );
  const authoringText = await readFile(
    join(project, "content/r19/objectives.authoring.json"),
    "utf8",
  );
  const authoring = JSON.parse(authoringText);
  if (authoring.source_corpus_sha256 !== digest(corpusText))
    throw Error("Objective authoring is bound to a different corpus");
  const report = validateAuthoring(JSON.parse(corpusText), authoring);
  const out = join(project, "artifacts/r19/P2");
  await mkdir(out, { recursive: true });
  await writeFile(
    join(out, "objective_coverage.tsv"),
    "topic_id\tnode_id\tsource_sha256\tgoal_key\n" +
      report.rows
        .map((row) =>
          [row.topic_id, row.node_id, row.source_sha256, row.goal_key].join(
            "\t",
          ),
        )
        .join("\n") +
      "\n",
  );
  const receipt = {
    ...report,
    rows: undefined,
    authoring_sha256: digest(authoringText),
  };
  await writeFile(
    join(out, "objective_authoring_progress.json"),
    JSON.stringify(receipt, null, 2) + "\n",
  );
  console.log(JSON.stringify(receipt, null, 2));
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
