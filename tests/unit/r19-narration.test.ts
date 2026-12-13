import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { buildNarration, narrationPartLimit } from "@/lib/r19/narration";
import { sourceText } from "@/lib/r19/text";
import type { R19Topic } from "@/lib/r19/types";

const words = (text: string) =>
  text.normalize("NFC").match(/[\p{L}\p{M}\p{N}'’]+/gu) ?? [];

describe("R19 full lesson audio coverage", () => {
  it("preserves the order and words of all 183 lessons and every visible diagram cell", async () => {
    const corpus = JSON.parse(
      await readFile("content/r19/corpus.json", "utf8"),
    ) as {
      topics: Omit<R19Topic, "diagrams" | "edition_id" | "objectives">[];
      diagrams: R19Topic["diagrams"];
    };
    expect(corpus.topics).toHaveLength(183);
    expect(corpus.diagrams).toHaveLength(6);
    let tables = 0;
    let diagrams = 0;
    for (const source of corpus.topics) {
      const topic = {
        ...source,
        diagrams: corpus.diagrams.filter((d) => d.topic_id === source.id),
      };
      const playback = buildNarration(topic);
      expect(playback.length, topic.id).toBeGreaterThan(0);
      expect(playback.length, topic.id).toBeLessThanOrEqual(512);
      expect(
        playback.every((p) => p.text.length <= narrationPartLimit + 1),
      ).toBe(true);
      expect(playback.map((p) => p.text).join(" "), source.code).not.toMatch(
        /,["”’)]?\.(?: |$)/u,
      );
      const expected: string[] = [];
      for (const node of source.nodes) {
        expected.push(sourceText(node.tree));
        if (node.kind === "table") tables++;
        for (const d of topic.diagrams.filter(
          (figure) => figure.after_node_id === node.id,
        )) {
          diagrams++;
          expected.push(d.title);
          const values = d.labels;
          if (d.kind === "timeline" || d.kind === "location_goal") {
            const mid = values.length / 2;
            for (let i = 0; i < mid; i++)
              expected.push(values[i]!, values[i + mid]!);
          } else expected.push(...values);
          expected.push(d.caption);
        }
      }
      expect(words(playback.map((p) => p.text).join(" ")), source.code).toEqual(
        words(expected.join(" ")),
      );
      expect(
        words(
          playback.flatMap((p) => p.fragments.map((f) => f.text)).join(" "),
        ),
        source.code,
      ).toEqual(words(expected.join(" ")));
      for (const node of source.nodes.filter(
        (n) => words(sourceText(n.tree)).length,
      ))
        expect(
          playback.some((p) => p.fragments.some((f) => f.anchor === node.id)),
          node.id,
        ).toBe(true);
      for (const diagram of topic.diagrams)
        expect(
          playback.some((p) =>
            p.fragments.some((f) => f.anchor === diagram.anchor),
          ),
          diagram.anchor,
        ).toBe(true);
    }
    expect(tables).toBe(58);
    expect(diagrams).toBe(6);
  });
});
