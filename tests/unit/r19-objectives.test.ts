import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { validateAuthoring } from "../../tools/masterbook/r19-objectives.mjs";

function fixture() {
  return {
    corpus: {
      edition: "R19",
      topics: [
        {
          id: "one",
          nodes: [
            {
              id: "one-rule",
              kind: "paragraph",
              markdown: "Nicht hängt vom Umfang ab.",
              source_sha256: "fixture",
            },
          ],
        },
        {
          id: "two",
          nodes: [
            {
              id: "two-rule",
              kind: "paragraph",
              markdown: "Eine weitere Regel.",
              source_sha256: "fixture",
            },
          ],
        },
      ],
    },
    authoring: {
      edition: "R19",
      status: "in_progress",
      reviewed_topic_ids: ["one"],
      goals: [
        {
          key: "negation.scope",
          title: "Olumsuzlanan bilgiyi ayırmak",
          outcome: "Olumsuzluğun kapsamını ayırt etmek.",
          scope: "Kaynakta anlatılan bağlamlar.",
          success_criterion: "Kapsama göre yeri anlamlandırır.",
          evidence: [{ node_id: "one-rule", quote: "Nicht hängt" }],
        },
      ],
      node_bindings: { "one-rule": ["negation.scope"] },
    },
  };
}

describe("R19 objective evidence and coverage", () => {
  it("keeps partial authoring explicitly unpublishable", () => {
    const { corpus, authoring } = fixture();
    const report = validateAuthoring(corpus, authoring);
    expect(report.topics_reviewed).toBe(1);
    expect(report.topics_total).toBe(2);
    expect(report.publishable).toBe(false);
  });

  it("rejects a source quotation that the linked node does not contain", () => {
    const { corpus, authoring } = fixture();
    authoring.goals[0]!.evidence[0]!.quote = "An invented rule";
    expect(() => validateAuthoring(corpus, authoring)).toThrow(
      "Unsupported source quotation",
    );
  });

  it("does not accept a reviewed topic that leaves an explanation unmapped", () => {
    const { corpus, authoring } = fixture();
    corpus.topics[0]!.nodes.push({
      id: "exception",
      kind: "paragraph",
      markdown: "An exception belongs to this rule.",
      source_sha256: "fixture",
    });
    expect(() => validateAuthoring(corpus, authoring)).toThrow(
      "Unmapped teaching node: exception",
    );
  });

  it("refuses to label unfinished source coverage complete", () => {
    const { corpus, authoring } = fixture();
    authoring.status = "complete";
    expect(() => validateAuthoring(corpus, authoring)).toThrow(
      "Partial coverage cannot be marked complete",
    );
  });

  it("rejects valid quotations from an unreviewed topic", () => {
    const { corpus, authoring } = fixture();
    authoring.goals[0]!.evidence[0] = {
      node_id: "two-rule",
      quote: "Eine weitere Regel.",
    };
    expect(() => validateAuthoring(corpus, authoring)).toThrow(
      "Evidence is outside mapped review scope",
    );
  });

  it("validates the actual authored goals against their locked R19 nodes", async () => {
    const corpus = JSON.parse(
      await readFile("content/r19/corpus.json", "utf8"),
    );
    const authoring = JSON.parse(
      await readFile("content/r19/objectives.authoring.json", "utf8"),
    );
    const report = validateAuthoring(corpus, authoring);
    expect(report.goals_authored).toBeGreaterThan(0);
    expect(report.topics_reviewed).toBeGreaterThan(0);
    expect(report.topics_total).toBe(183);
    expect(
      report.rows.every((row: { source_sha256: string }) =>
        /^[a-f0-9]{64}$/.test(row.source_sha256),
      ),
    ).toBe(true);
    if (authoring.status !== "complete") expect(report.publishable).toBe(false);
  });
});
