import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { compileTopic, sha256 } from "../../tools/masterbook/markdown.mjs";
import manifest from "../../MANIFEST.json";

// Regression fixtures for the installed app. Never import editorial source files.
const snapshot = () => readFile("content/r19/corpus.json", "utf8");
describe("Installed reader compatibility", () => {
  it("preserves punctuation, line breaks, Unicode and escaped table separators", () => {
    const source =
      "Önce açıklama: nicht, kein; ı/İ/ß.\n\n| Başlık | Örnek |\n| --- | --- |\n| A \\| B | **für mich** |\n\n- **Ich bin hier.** — Buradayım.\n";
    const { nodes, trailing } = compileTopic(source, "test");
    expect(
      nodes
        .map(
          (n: { leading: string; markdown: string }) => n.leading + n.markdown,
        )
        .join("") + trailing,
    ).toBe(source);
    const table = nodes.find((n: { kind: string }) => n.kind === "table");
    if (!table) throw new Error("GFM table was not parsed");
    expect(table.tree.children[1].children[0].children[0].value).toBe("A | B");
  });

  it("round-trips every installed body and checks all six diagram anchors", async () => {
    const corpus = JSON.parse(await snapshot());
    let tables = 0;
    for (const topic of corpus.topics) {
      const rebuilt = compileTopic(topic.body_markdown, topic.id);
      expect(sha256(topic.body_markdown)).toBe(topic.body_sha256);
      expect(
        rebuilt.nodes.map((n: { markdown: string }) => n.markdown),
      ).toEqual(topic.nodes.map((n: { markdown: string }) => n.markdown));
      tables += rebuilt.nodes.filter(
        (node: { kind: string }) => node.kind === "table",
      ).length;
    }
    expect(corpus.chapters).toHaveLength(16);
    expect(corpus.topics).toHaveLength(183);
    expect(tables).toBe(58);
    expect(corpus.diagrams).toHaveLength(6);
    for (const topic of corpus.topics) {
      expect(
        topic.nodes
          .map(
            (n: { leading: string; markdown: string }) =>
              n.leading + n.markdown,
          )
          .join("") + topic.trailing,
      ).toBe(topic.body_markdown);
    }
    const timeline = corpus.diagrams.find(
      (d: { kind: string }) => d.kind === "timeline",
    );
    expect(timeline.caption).toContain("Mert");
    expect(timeline.caption).not.toContain("Konzert");
    for (const diagram of corpus.diagrams) {
      const host = corpus.topics.find(
        (t: { id: string }) => t.id === diagram.topic_id,
      );
      if (!host) throw new Error("Diagram topic was not imported");
      const node = host.nodes.find(
        (n: { id: string }) => n.id === diagram.after_node_id,
      );
      if (!node) throw new Error("Diagram explanation was not imported");
      expect(node.kind).toBe("paragraph");
      expect(node.markdown.length).toBeGreaterThan(20);
    }
  });
  it("detects an altered rule even if the number of topics stays the same", async () => {
    const text = await snapshot();
    const expected = manifest.files["content/r19/corpus.json"].sha256;
    expect(sha256(text)).toBe(expected);
    const corpus = JSON.parse(text);
    corpus.topics[0].body_markdown += "Eine unbestätigte Änderung.";
    expect(sha256(JSON.stringify(corpus, null, 2) + "\n")).not.toBe(expected);
  });
});
