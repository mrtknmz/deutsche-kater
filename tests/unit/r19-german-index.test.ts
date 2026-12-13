import { describe, expect, it } from "vitest";
import type { R19Catalog } from "@/lib/r19/types";
import { germanIndexHits } from "@/lib/r19/german-index";
import stored from "@/content/r19/german-index.json";
import source from "@/content/r19/corpus.json";

const topics: R19Catalog["topics"] = source.topics.map((t) => ({
  id: t.id,
  code: t.code,
  anchor: t.anchor,
  title: t.title,
  de_title: t.de_title,
  chapter_id: t.chapter_id,
  order: t.order,
  pdf_page_start: t.pdf_page_start,
  read_at: null,
  self_assessment: null,
  objectives: [],
}));

describe("German book index search", () => {
  it("preserves every index entry and resolves each distinct linked lesson", () => {
    expect(stored).toEqual(source.index);
    for (const entry of source.index) {
      const hits = germanIndexHits(entry.term, topics);
      const visible = hits.map((hit) => hit.topic_code);
      for (const id of entry.topic_ids) {
        expect(visible, entry.term).toContain(
          topics.find((t) => t.id === id)!.code,
        );
      }
      expect(new Set(visible).size).toBe(visible.length);
    }
  });

  it("finds folded spellings, grouped terms and only topics visible in the current catalog", () => {
    expect(germanIndexHits("abhangen von", topics)[0]?.score).toBe(5);
    expect(germanIndexHits("AussErhalb", topics)[0]?.excerpt).toBe("außerhalb");
    expect(
      germanIndexHits("trotzdem", topics).some(
        (h) => h.topic_code === "R19-T-092",
      ),
    ).toBe(true);
    expect(germanIndexHits("Dativ im Passiv", [])).toEqual([]);
    expect(germanIndexHits("???", topics)).toEqual([]);
  });
});
