import assert from "node:assert/strict";
import { readFile, realpath } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadR19Activities } from "./r19-activities.mjs";
import { sha256 } from "./r19-contract.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const manifestFile = await readFile(join(root, "MANIFEST.json"));
const manifest = JSON.parse(manifestFile);
assert.equal(manifest.edition, "R19");
assert.equal(
  (await readFile(join(root, "MANIFEST.sha256"), "utf8")).trim(),
  sha256(manifestFile) + "  MANIFEST.json",
);
assert.ok(manifest.files["tools/masterbook/final-edition.json"]);
const source = [
  "activities.authoring.json",
  "assessment.authoring.json",
  "corpus.json",
  "german-index.json",
  "objectives.authoring.json",
  "r19_learning_objectives.json",
  "release.json",
];
for (const name of source) assert.ok(manifest.files["content/r19/" + name]);
for (const [name, expected] of Object.entries(manifest.files)) {
  assert.match(
    name,
    /^(content\/r19\/[a-z0-9_.-]+\.json|supabase\/migrations\/\d{14}_r19_[a-z0-9_]+\.sql|tools\/masterbook\/final-edition\.json)$/,
  );
  const path = resolve(root, name);
  assert.equal(await realpath(path), path);
  const data = await readFile(path);
  assert.equal(data.length, expected.bytes, name);
  assert.equal(sha256(data), expected.sha256, name);
}
const { release, rows, bank } = await loadR19Activities(root);
const corpus = JSON.parse(
  await readFile(join(root, "content/r19/corpus.json"), "utf8"),
);
const index = JSON.parse(
  await readFile(join(root, "content/r19/german-index.json"), "utf8"),
);
assert.deepEqual(index, corpus.index);
assert.equal(rows.material_topics.length, release.counts.topics);
assert.equal(rows.material_nodes.length, release.counts.all_nodes);
assert.equal(rows.learning_objectives.length, release.counts.objectives);
assert.equal(
  bank.items.filter((i) => i.kind === "open_feedback").length,
  release.counts.objectives,
);
console.log(
  `HANDOFF VERIFY PASS (R19: ${rows.material_topics.length} topics, ${rows.learning_objectives.length} goals, ${bank.items.length} activities)`,
);
