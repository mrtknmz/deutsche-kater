import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile, rename } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateAuthoring } from "./r19-objectives.mjs";

const project = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const R19_NAMESPACE = "2cdbd4c5-6e24-58a3-bf37-6f979db01c77";
export const sha256 = (value) =>
  createHash("sha256").update(value).digest("hex");

export function uuidV5(name, namespace = R19_NAMESPACE) {
  const bytes = createHash("sha1")
    .update(Buffer.from(namespace.replaceAll("-", ""), "hex"))
    .update(name, "utf8")
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

export const sourceIdentity = (kind, sourceId) =>
  uuidV5(`R19/${kind}/${sourceId}`);
const unique = (values) => [...new Set(values)];
const closedTaskTypes = new Set([
  "single_choice",
  "controlled_gap",
  "context_match",
]);

/** Produces importable source metadata, never answer keys or learner scores. */
export function compileR19Contract(corpus, authoring, assessment, hashes) {
  const report = validateAuthoring(corpus, authoring);
  if (!report.publishable)
    throw Error("Complete objective authoring is required");
  if (
    authoring.source_corpus_sha256 !== hashes.corpus ||
    assessment.source_corpus_sha256 !== hashes.corpus
  )
    throw Error("Source corpus hash mismatch");
  if (assessment.edition !== "R19" || assessment.schema_version !== 1)
    throw Error("Unknown assessment metadata edition");
  const policy = assessment.policy;
  if (
    policy.cefr_without_explicit_source !== null ||
    policy.hard_prerequisites.length ||
    policy.reading_access !== "all_topics_open" ||
    policy.source_order !== "advisory" ||
    policy.reading_or_self_report_is_not_mastery !== true ||
    policy.open_feedback_never_sets_mastery !== true ||
    policy.text_or_tts_is_not_spoken_or_listening_assessment !== true ||
    policy.closed_eligibility_is_not_an_authored_item !== true
  )
    throw Error("Unsafe assessment or access policy");
  const goalKeys = new Set(authoring.goals.map((goal) => goal.key));
  const assignments = new Map();
  for (const assignment of assessment.assignments) {
    if (!goalKeys.has(assignment.key) || assignments.has(assignment.key))
      throw Error(
        `Unknown or repeated assessment assignment: ${assignment.key}`,
      );
    const profile = assessment.profiles[assignment.profile_id];
    if (
      !profile ||
      !profile.allowed_tasks?.length ||
      profile.open_feedback_only !== true
    )
      throw Error(`Invalid assessment profile: ${assignment.profile_id}`);
    if (
      ["WRITTEN_COMMUNICATION", "SPOKEN_INTERACTION"].includes(
        assignment.profile_id,
      ) &&
      (profile.closed_counts_toward_practice_state !== false ||
        profile.closed_evidence_dimension !== "supporting_knowledge_only")
    )
      throw Error(
        "Supporting written knowledge cannot prove communication mastery",
      );
    if (
      profile.closed_counts_toward_practice_state &&
      !profile.allowed_tasks.some((type) => closedTaskTypes.has(type))
    )
      throw Error("Scored profile has no closed task type");
    assignments.set(assignment.key, assignment);
  }
  if (assignments.size !== goalKeys.size)
    throw Error("Unclassified learning objective");

  const editionId = sourceIdentity("edition", "R19");
  const curriculumId = sourceIdentity("curriculum", "R19");
  const chapterById = new Map(
    corpus.chapters.map((chapter) => [chapter.id, chapter]),
  );
  const nodeById = new Map(
    corpus.topics.flatMap((topic) =>
      topic.nodes.map((node) => [node.id, { topic, node }]),
    ),
  );
  const rowsByGoal = new Map(authoring.goals.map((goal) => [goal.key, []]));
  for (const row of report.rows) rowsByGoal.get(row.goal_key).push(row);

  const chapters = corpus.chapters.map((chapter) => ({
    id: sourceIdentity("chapter", chapter.id),
    source_id: chapter.id,
    edition_id: editionId,
    curriculum_id: curriculumId,
    code: `R19-C-${String(chapter.order).padStart(2, "0")}`,
    order: chapter.order,
    title: chapter.title,
    de_title: chapter.de_title,
    pdf_page_start: chapter.pdf_page_start,
    pdf_page_end: chapter.pdf_page_end,
  }));
  const topics = corpus.topics.map((topic) => {
    if (!chapterById.has(topic.chapter_id))
      throw Error(`Unknown chapter: ${topic.chapter_id}`);
    return {
      id: sourceIdentity("topic", topic.id),
      source_id: topic.id,
      edition_id: editionId,
      chapter_id: sourceIdentity("chapter", topic.chapter_id),
      code: topic.code,
      anchor: topic.anchor,
      order: topic.order,
      title: topic.title,
      de_title: topic.de_title,
      pdf_page_start: topic.pdf_page_start,
      body_sha256: topic.body_sha256,
    };
  });
  const objectives = authoring.goals.map((goal, index) => {
    const bindings = rowsByGoal.get(goal.key);
    const sourceTopics = unique(bindings.map((row) => row.topic_id)).sort(
      (left, right) => Number(left.slice(-3)) - Number(right.slice(-3)),
    );
    const assignment = assignments.get(goal.key);
    const profile = assessment.profiles[assignment.profile_id];
    return {
      id: sourceIdentity("objective", goal.key),
      code: `R19-O-${String(index + 1).padStart(3, "0")}`,
      edition_id: editionId,
      key: goal.key,
      order: index + 1,
      title: goal.title,
      outcome: goal.outcome,
      scope: goal.scope,
      success_criterion: goal.success_criterion,
      primary_topic_id: sourceIdentity("topic", sourceTopics[0]),
      source_topic_ids: sourceTopics,
      topic_ids: sourceTopics.map((id) => sourceIdentity("topic", id)),
      node_ids: bindings.map((row) => row.node_id),
      cefr_min: null,
      cefr_target: null,
      assessment_profile_id: assignment.profile_id,
      activity_eligibility: profile,
      evidence: goal.evidence.map((evidence) => ({
        ...evidence,
        material_node_id: sourceIdentity("node", evidence.node_id),
        source_sha256: nodeById.get(evidence.node_id).node.source_sha256,
      })),
    };
  });
  const objectiveByKey = new Map(
    objectives.map((objective) => [objective.key, objective]),
  );
  const coverage = report.rows.map((row) => ({
    ...row,
    material_topic_id: sourceIdentity("topic", row.topic_id),
    material_node_id: sourceIdentity("node", row.node_id),
    objective_id: objectiveByKey.get(row.goal_key).id,
    objective_code: objectiveByKey.get(row.goal_key).code,
  }));
  const relations = assessment.objective_relations.map((relation) => {
    if (
      !["SEQUENCING", "REINFORCES"].includes(relation.type) ||
      !objectiveByKey.has(relation.source_key) ||
      !objectiveByKey.has(relation.target_key) ||
      relation.source_key === relation.target_key ||
      !relation.evidence?.length
    )
      throw Error("Invalid source-supported objective relation");
    for (const evidence of relation.evidence) {
      const node = nodeById.get(evidence.node_id)?.node;
      if (
        !node ||
        !node.markdown.includes(evidence.quote) ||
        !authoring.node_bindings[node.id]?.includes(relation.source_key) ||
        !authoring.node_bindings[node.id]?.includes(relation.target_key)
      )
        throw Error("Unsupported objective relation evidence");
    }
    return {
      ...relation,
      source_id: objectiveByKey.get(relation.source_key).id,
      target_id: objectiveByKey.get(relation.target_key).id,
    };
  });
  const ids = [
    editionId,
    curriculumId,
    ...chapters.map((x) => x.id),
    ...topics.map((x) => x.id),
    ...objectives.map((x) => x.id),
  ];
  if (unique(ids).length !== ids.length)
    throw Error("Repeated material identity");
  return {
    schema_version: 1,
    edition: "R19",
    edition_id: editionId,
    curriculum: {
      id: curriculumId,
      code: "DEUTSCH_R19",
      name: "Deutsch Masterbook",
      version: "R19",
    },
    source_lock: {
      pdf_sha256: corpus.source_pdf_sha256,
      corpus_sha256: hashes.corpus,
      authoring_sha256: hashes.authoring,
      assessment_sha256: hashes.assessment,
    },
    policy,
    chapters,
    topics,
    objectives,
    relations,
    coverage,
  };
}

async function save(path, text) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.tmp`, text);
  await rename(`${path}.tmp`, path);
}

export async function buildContract(root = project) {
  const folder = join(root, "content/r19");
  const [corpusText, authoringText, assessmentText] = await Promise.all([
    readFile(join(folder, "corpus.json"), "utf8"),
    readFile(join(folder, "objectives.authoring.json"), "utf8"),
    readFile(join(folder, "assessment.authoring.json"), "utf8"),
  ]);
  const corpus = JSON.parse(corpusText);
  const contract = compileR19Contract(
    corpus,
    JSON.parse(authoringText),
    JSON.parse(assessmentText),
    {
      corpus: sha256(corpusText),
      authoring: sha256(authoringText),
      assessment: sha256(assessmentText),
    },
  );
  const text = JSON.stringify(contract, null, 2) + "\n";
  const release = {
    schema_version: 1,
    edition: "R19",
    edition_id: contract.edition_id,
    curriculum_id: contract.curriculum.id,
    stage: "SOURCE_PACKAGE_COMPLETE",
    source_lock: contract.source_lock,
    objectives_sha256: sha256(text),
    counts: {
      chapters: contract.chapters.length,
      topics: contract.topics.length,
      objectives: contract.objectives.length,
      teaching_nodes: unique(contract.coverage.map((row) => row.node_id))
        .length,
      all_nodes: corpus.topics.reduce(
        (count, topic) => count + topic.nodes.length,
        0,
      ),
      diagrams: corpus.diagrams.length,
    },
    app_integrated: false,
    production_published: false,
  };
  const columns = [
    "topic_id",
    "node_id",
    "source_sha256",
    "goal_key",
    "material_topic_id",
    "material_node_id",
    "objective_id",
    "objective_code",
  ];
  const tsv =
    columns.join("\t") +
    "\n" +
    contract.coverage
      .map((row) => columns.map((key) => row[key]).join("\t"))
      .join("\n") +
    "\n";
  await save(join(folder, "r19_learning_objectives.json"), text);
  await save(join(root, "artifacts/r19/P2/r19_objective_coverage.tsv"), tsv);
  await save(
    join(folder, "release.json"),
    JSON.stringify(release, null, 2) + "\n",
  );
  return release;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  buildContract()
    .then((release) => console.log(JSON.stringify(release, null, 2)))
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
