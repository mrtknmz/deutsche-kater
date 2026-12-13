import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { sha256, sourceIdentity } from "./r19-contract.mjs";

export const materialTableKeys = {
  curricula: ["id"],
  material_editions: ["id"],
  curriculum_phases: ["id"],
  material_chapters: ["id"],
  modules: ["id"],
  material_topics: ["id"],
  learning_objectives: ["id"],
  material_nodes: ["id"],
  material_diagrams: ["id"],
  material_node_objectives: ["node_id", "objective_id"],
};

function strings(value) {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object")
    return Object.values(value).flatMap(strings);
  return [];
}

export async function loadR19Package(root) {
  const folder = join(root, "content/r19");
  const [corpusText, objectiveText, releaseText] = await Promise.all([
    readFile(join(folder, "corpus.json"), "utf8"),
    readFile(join(folder, "r19_learning_objectives.json"), "utf8"),
    readFile(join(folder, "release.json"), "utf8"),
  ]);
  const release = JSON.parse(releaseText);
  const corpus = JSON.parse(corpusText);
  const contract = JSON.parse(objectiveText);
  if (
    release.edition !== "R19" ||
    release.stage !== "SOURCE_PACKAGE_COMPLETE" ||
    sha256(corpusText) !== release.source_lock.corpus_sha256 ||
    sha256(objectiveText) !== release.objectives_sha256 ||
    contract.edition_id !== release.edition_id ||
    contract.curriculum.id !== release.curriculum_id ||
    corpus.source_pdf_sha256 !== release.source_lock.pdf_sha256
  )
    throw Error("R19 package integrity mismatch");
  const { edition_id: editionId } = release;
  const corpusTopics = new Map(corpus.topics.map((topic) => [topic.id, topic]));
  const rows = {
    curricula: [{ ...contract.curriculum, is_active: false }],
    material_editions: [
      {
        id: editionId,
        code: "R19",
        curriculum_id: release.curriculum_id,
        pdf_sha256: release.source_lock.pdf_sha256,
        corpus_sha256: release.source_lock.corpus_sha256,
        objectives_sha256: release.objectives_sha256,
        is_active: false,
      },
    ],
    curriculum_phases: contract.chapters.map((chapter) => ({
      id: chapter.id,
      curriculum_id: release.curriculum_id,
      code: chapter.code,
      name: chapter.title,
      phase_order: chapter.order,
      cefr_min_level_id: null,
      cefr_target_level_id: null,
    })),
    material_chapters: contract.chapters.map((chapter) => ({
      id: chapter.id,
      edition_id: editionId,
      source_id: chapter.source_id,
      title: chapter.title,
      de_title: chapter.de_title,
      sort_order: chapter.order,
      pdf_page_start: chapter.pdf_page_start,
      pdf_page_end: chapter.pdf_page_end,
    })),
    modules: contract.topics.map((topic) => ({
      id: topic.id,
      phase_id: topic.chapter_id,
      code: topic.code,
      name: topic.title,
      module_order: topic.order,
    })),
    material_topics: contract.topics.map((topic) => {
      const source = corpusTopics.get(topic.source_id);
      return {
        id: topic.id,
        edition_id: editionId,
        chapter_id: topic.chapter_id,
        source_id: topic.source_id,
        topic_code: topic.code,
        anchor: topic.anchor,
        title: topic.title,
        de_title: topic.de_title,
        sort_order: topic.order,
        pdf_page_start: topic.pdf_page_start,
        body_markdown: source.body_markdown,
        body_sha256: source.body_sha256,
        trailing: source.trailing,
      };
    }),
    learning_objectives: contract.objectives.map((goal) => ({
      id: goal.id,
      topic_code: goal.code,
      module_id: goal.primary_topic_id,
      objective_order: goal.order,
      title: goal.title,
      description: goal.outcome,
      cefr_min_level_id: null,
      cefr_target_level_id: null,
      estimated_minutes: null,
      is_active: false,
      version: 19,
      material_edition_id: editionId,
      objective_key: goal.key,
      scope_tr: goal.scope,
      success_criterion_tr: goal.success_criterion,
      activity_eligibility: {
        profile_id: goal.assessment_profile_id,
        ...goal.activity_eligibility,
      },
    })),
    material_nodes: corpus.topics.flatMap((topic) =>
      topic.nodes.map((node) => ({
        id: sourceIdentity("node", node.id),
        edition_id: editionId,
        topic_id: sourceIdentity("topic", topic.id),
        source_id: node.id,
        sort_order: node.order,
        kind: node.kind,
        source_start: node.source_start,
        source_end: node.source_end,
        leading: node.leading,
        markdown: node.markdown,
        tree: node.tree,
        source_sha256: node.source_sha256,
      })),
    ),
    material_diagrams: corpus.diagrams.map((diagram) => ({
      id: sourceIdentity("diagram", diagram.anchor),
      edition_id: editionId,
      topic_id: sourceIdentity("topic", diagram.topic_id),
      after_node_id: sourceIdentity("node", diagram.after_node_id),
      anchor: diagram.anchor,
      title: diagram.title,
      caption: diagram.caption,
      diagram,
      search_text: [
        diagram.title,
        diagram.caption,
        ...strings(diagram.labels),
        ...strings(diagram.boxes),
      ].join(" "),
      pdf_page: diagram.pdf_page,
    })),
    material_node_objectives: contract.coverage.map((row) => ({
      edition_id: editionId,
      node_id: row.material_node_id,
      objective_id: row.objective_id,
    })),
  };
  for (const [table, data] of Object.entries(rows)) {
    if (!data.length || !materialTableKeys[table])
      throw Error(`Missing import rows: ${table}`);
  }
  return { release, corpus, contract, rows };
}

/** Identifier names come only from the closed table map and generated row keys. */
export async function upsertPgRows(client, table, rows) {
  const keys = materialTableKeys[table];
  if (!keys || !rows.length) throw Error("Unknown material import target");
  const columns = Object.keys(rows[0]);
  if (columns.some((column) => !/^[a-z][a-z0-9_]*$/.test(column)))
    throw Error("Invalid material column");
  const select = columns.map((column) => `"${column}"`).join(",");
  const conflict = keys.map((key) => `"${key}"`).join(",");
  const updates = columns
    .filter((column) => !keys.includes(column))
    .map((column) => `"${column}"=excluded."${column}"`)
    .join(",");
  for (let offset = 0; offset < rows.length; offset += 100) {
    await client.query(
      `insert into public."${table}"(${select}) select ${select}
      from jsonb_populate_recordset(null::public."${table}",$1::jsonb)
      on conflict(${conflict}) do update set ${updates}`,
      [JSON.stringify(rows.slice(offset, offset + 100))],
    );
  }
}

export async function stageR19Pg(client, bundle) {
  const { release, rows } = bundle;
  await client.query("begin");
  try {
    await client.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [
      release.edition_id,
    ]);
    const existing = (
      await client.query("select * from public.material_editions where id=$1", [
        release.edition_id,
      ])
    ).rows[0];
    if (
      existing &&
      (existing.pdf_sha256 !== release.source_lock.pdf_sha256 ||
        existing.corpus_sha256 !== release.source_lock.corpus_sha256 ||
        existing.objectives_sha256 !== release.objectives_sha256)
    )
      throw Error("An existing R19 edition has different source hashes");
    if (!existing?.is_active)
      for (const [table, data] of Object.entries(rows))
        await upsertPgRows(client, table, data);
    await client.query("commit");
    return {
      already_active: existing?.is_active === true,
      counts: Object.fromEntries(
        Object.entries(rows).map(([table, data]) => [table, data.length]),
      ),
    };
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}
