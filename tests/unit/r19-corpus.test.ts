import { describe, expect, it } from "vitest";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
// The importer is deliberately executable outside Next and never accesses a DB.
import {
  activeR19Source,
  buildCorpus,
  compileTopic,
} from "../../tools/masterbook/r19-compiler.mjs";

describe("R19 source preservation", () => {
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

  it("imports all source bodies and the six final rendered diagrams", async () => {
    const { corpus, inventory } = await buildCorpus();
    const source = JSON.parse(
      await readFile(join(activeR19Source.sourceRoot, "book.json"), "utf8"),
    );
    expect(corpus.chapters).toHaveLength(16);
    expect(corpus.topics).toHaveLength(183);
    expect(inventory.source_round_trip_passed).toBe(183);
    expect(inventory.logical_tables).toBe(58);
    expect(corpus.diagrams).toHaveLength(6);
    for (const topic of corpus.topics) {
      const block = source.blocks.find(
        (b: { anchor: string }) => b.anchor === topic.anchor,
      );
      expect(topic.body_markdown).toBe(block.body);
      expect(
        topic.nodes
          .map(
            (n: { leading: string; markdown: string }) =>
              n.leading + n.markdown,
          )
          .join("") + topic.trailing,
      ).toBe(block.body);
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
    expect(inventory.objective_count).toBeNull();
  });

  it("refuses an altered rule even when the book still contains 183 topics", async () => {
    const temporary = await mkdtemp(join(tmpdir(), "r19-invalid-source-"));
    try {
      const source = JSON.parse(
        await readFile(join(activeR19Source.sourceRoot, "book.json"), "utf8"),
      );
      source.blocks[0].body += "\nEine unbestätigte Änderung.";
      await writeFile(join(temporary, "book.json"), JSON.stringify(source));
      const lock = JSON.parse(await readFile(activeR19Source.lockPath, "utf8"));
      const lockPath = join(temporary, "source-lock.json");
      await writeFile(
        lockPath,
        JSON.stringify({
          ...lock,
          files: { "book.json": lock.files["book.json"] },
        }),
      );
      await expect(
        buildCorpus({ sourceRoot: temporary, lockPath }),
      ).rejects.toThrow("R19 source hash mismatch: book.json");
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  });
});
