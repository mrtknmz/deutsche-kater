import "server-only";
import data from "@/content/wortliste/bank.json";
import type { LexicalEntry, WordLevel, WortlisteManifest } from "./types";
export const vocabularyRecipe = "wortliste-reviewed-original-examples-v2";
export const vocabularyHash = data.hash;
export const vocabularyEntries = data.entries as LexicalEntry[];
const byId = new Map(vocabularyEntries.map((e) => [e.id, e]));
export const vocabularyEntry = (id: string) => byId.get(id);
export const vocabularySources = data.sources;
export function vocabularyManifest(): WortlisteManifest {
  const counts = { A1: 0, A2: 0, B1: 0, B2: 0 } satisfies Record<
    WordLevel,
    number
  >;
  for (const entry of vocabularyEntries) counts[entry.level]++;
  return {
    hash: vocabularyHash,
    counts,
    entries: vocabularyEntries.map(
      ({ id, lemma, article, reflexive, level, kind }) => ({
        id,
        lemma,
        article,
        reflexive,
        level,
        kind,
      }),
    ),
  };
}
