import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  compileR19Contract,
  uuidV5,
} from "../../tools/masterbook/r19-contract.mjs";

type Inputs = Parameters<typeof compileR19Contract>;
let inputs: Inputs;
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");

beforeAll(async () => {
  const texts = await Promise.all(
    [
      "corpus.json",
      "objectives.authoring.json",
      "assessment.authoring.json",
    ].map((file) => readFile(`content/r19/${file}`, "utf8")),
  );
  inputs = [
    JSON.parse(texts[0]!),
    JSON.parse(texts[1]!),
    JSON.parse(texts[2]!),
    {
      corpus: digest(texts[0]!),
      authoring: digest(texts[1]!),
      assessment: digest(texts[2]!),
    },
  ];
});

describe("R19 import contract", () => {
  it("uses RFC UUID v5 identities and keeps objective IDs independent of list ordering", () => {
    expect(
      uuidV5("www.example.com", "6ba7b810-9dad-11d1-80b4-00c04fd430c8"),
    ).toBe("2ed6657d-e927-568b-95e1-2665a8aea6a2");
    const original = compileR19Contract(...inputs);
    const reordered = structuredClone(inputs);
    reordered[1].goals.reverse();
    const other = compileR19Contract(...reordered);
    const identities = (value: typeof original) =>
      Object.fromEntries(
        value.objectives.map((goal: { key: string; id: string }) => [
          goal.key,
          goal.id,
        ]),
      );
    expect(identities(other)).toEqual(identities(original));
  });

  it("refuses partial authoring and a package tied to a different source corpus", () => {
    const partial = structuredClone(inputs);
    partial[1].status = "in_progress";
    expect(() => compileR19Contract(...partial)).toThrow(
      "Complete objective authoring",
    );
    const wrongSource = structuredClone(inputs);
    wrongSource[3].corpus = "0".repeat(64);
    expect(() => compileR19Contract(...wrongSource)).toThrow(
      "Source corpus hash mismatch",
    );
  });

  it("does not convert supporting knowledge or model feedback into communication mastery", () => {
    for (const profile of ["WRITTEN_COMMUNICATION", "SPOKEN_INTERACTION"]) {
      const unsafe = structuredClone(inputs);
      unsafe[2].profiles[profile].closed_counts_toward_practice_state = true;
      expect(() => compileR19Contract(...unsafe)).toThrow(
        "cannot prove communication mastery",
      );
    }
    const unclassified = structuredClone(inputs);
    unclassified[2].assignments.pop();
    expect(() => compileR19Contract(...unclassified)).toThrow(
      "Unclassified learning objective",
    );
  });

  it("rejects invented CEFR labels and a hard access lock", () => {
    const cefr = structuredClone(inputs);
    cefr[2].policy.cefr_without_explicit_source = "B2";
    expect(() => compileR19Contract(...cefr)).toThrow(
      "Unsafe assessment or access policy",
    );
    const locked = structuredClone(inputs);
    locked[2].policy.hard_prerequisites.push("made.up");
    expect(() => compileR19Contract(...locked)).toThrow(
      "Unsafe assessment or access policy",
    );
  });

  it("binds the actual release to all teaching nodes and its exact objective bytes", async () => {
    const contract = compileR19Contract(...inputs);
    const teachingNodes = inputs[0].topics.flatMap(
      (topic: { nodes: { id: string; kind: string }[] }) =>
        topic.nodes
          .filter((node) => !["heading", "thematicBreak"].includes(node.kind))
          .map((node) => node.id),
    );
    expect(
      new Set(contract.coverage.map((row: { node_id: string }) => row.node_id)),
    ).toEqual(new Set(teachingNodes));
    expect(
      contract.objectives.every(
        (goal: { cefr_min: null; cefr_target: null }) =>
          goal.cefr_min === null && goal.cefr_target === null,
      ),
    ).toBe(true);
    const release = JSON.parse(
      await readFile("content/r19/release.json", "utf8"),
    );
    const compiled = await readFile(
      "content/r19/r19_learning_objectives.json",
      "utf8",
    );
    expect(release.objectives_sha256).toBe(digest(compiled));
    expect(release.source_lock.corpus_sha256).toBe(inputs[3].corpus);
    expect(release.counts.objectives).toBe(contract.objectives.length);
    expect(release.app_integrated).toBe(false);
  });
});
