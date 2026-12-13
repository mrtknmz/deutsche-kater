import "server-only";
import index from "@/content/r19/german-index.json";
import { foldedSearch } from "./text";
import type { R19Catalog } from "./types";

const key = (value: string) =>
  foldedSearch(value)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const spelling = (value: string) => value.normalize("NFC").toLowerCase();
const indexed = index.map((entry) => ({
  ...entry,
  aliases: [entry.term, ...entry.term.split(" / ")].map((term) => ({
    folded: key(term),
    spelling: spelling(term),
  })),
}));

export function germanIndexEntries(query: string) {
  const folded = key(query);
  if (folded.length < 2) return [];
  const original = spelling(query);
  const seen = new Set<string>();
  return indexed
    .map((entry) => ({
      entry,
      score: entry.aliases.some((alias) => alias.spelling === original)
        ? 6
        : entry.aliases.some((alias) => alias.folded === folded)
          ? 5
          : folded.length >= 5 &&
              entry.aliases.some((alias) => alias.folded.startsWith(folded))
            ? 2
            : 0,
    }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .flatMap(({ entry, score }) =>
      entry.topic_ids.flatMap((id) => {
        if (seen.has(id)) return [];
        seen.add(id);
        return [{ sourceId: id, excerpt: entry.term, score }];
      }),
    );
}

export function germanIndexHits(query: string, topics: R19Catalog["topics"]) {
  const byId = new Map(topics.map((topic) => [topic.id, topic]));
  return germanIndexEntries(query).flatMap(({ sourceId, excerpt, score }) => {
    const topic = byId.get(sourceId);
    return topic
      ? [
          {
            topic_code: topic.code,
            topic_title: topic.title,
            source_node_id: `${topic.id}-n001`,
            fragment: topic.anchor,
            excerpt,
            score,
          },
        ]
      : [];
  });
}
