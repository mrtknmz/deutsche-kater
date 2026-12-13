import { z } from "zod";
import { foldedSearch } from "@/lib/r19/text";

export const wordLevels = ["A1", "A2", "B1", "B2"] as const;
export const wordKinds = ["noun", "verb", "other"] as const;
const asciiUmlauts: Record<string, string> = {
  ä: "ae",
  ö: "oe",
  ü: "ue",
  Ä: "Ae",
  Ö: "Oe",
  Ü: "Ue",
};
export type WordLevel = (typeof wordLevels)[number];
export type WordKind = (typeof wordKinds)[number];
export type VocabularyMark = { id: string; marked: boolean; revision: number };
export type VocabularyPool = "all" | "marked";
export function vocabularyIssueMessage(failure: unknown, fallback: string) {
  // Browser/network exceptions are often English. Preserve the deliberately
  // written API message while keeping these native failures readable in Turkish.
  return failure instanceof Error && failure.name === "Error"
    ? failure.message
    : fallback;
}
export const wortlisteChoice = z
  .object({
    level: z.enum(["all", ...wordLevels]).default("all"),
    kind: z.enum(["all", ...wordKinds]).default("all"),
    query: z.string().trim().max(100).optional(),
  })
  .strict();
export type WortlisteChoice = z.infer<typeof wortlisteChoice>;
export type LexicalEntry = {
  id: string;
  lemma: string;
  level: WordLevel;
  kind: WordKind;
  article: "der" | "die" | "das" | null;
  reflexive: boolean;
  refs: { source: string; page: number; heading?: string; surface?: string }[];
};
export type VocabularyPoolEntry = Pick<
  LexicalEntry,
  "id" | "lemma" | "level" | "kind" | "article" | "reflexive"
>;
const phrase = z.string().trim().min(1).max(400);
export const vocabularyExplanation = z
  .object({
    meaningTr: phrase,
    exampleDe: phrase,
    exampleTr: phrase,
    usageTr: z.string().trim().min(10).max(700),
    noun: z
      .object({
        article: z.enum(["der", "die", "das"]),
        plural: phrase.nullable(),
        number: z.enum(["regular", "singularOnly", "pluralOnly"]),
        noteTr: z.string().trim().max(400).nullable(),
      })
      .strict()
      .nullable(),
    verb: z
      .object({
        patternDe: phrase,
        noteTr: phrase,
        thirdPerson: phrase,
        past: phrase,
        perfect: phrase,
        prepositions: z
          .array(
            z
              .object({
                preposition: z.string().min(1).max(40),
                case: z.enum(["Akkusativ", "Dativ", "Genitiv"]),
                patternDe: phrase,
                meaningTr: phrase,
              })
              .strict(),
          )
          .max(3),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type VocabularyExplanation = z.infer<typeof vocabularyExplanation>;
function seaSense(entry: LexicalEntry) {
  return (
    entry.kind === "noun" && entry.lemma === "See" && entry.article === "die"
  );
}
export function vocabularyToolSchema(entry: LexicalEntry) {
  const noun = vocabularyExplanation.shape.noun.unwrap();
  return vocabularyExplanation.extend({
    noun:
      entry.kind === "noun"
        ? noun.extend({
            article: entry.article
              ? z.literal(entry.article)
              : noun.shape.article,
            number: seaSense(entry)
              ? z.literal("singularOnly")
              : noun.shape.number,
            plural: seaSense(entry) ? z.null() : noun.shape.plural,
          })
        : z.null(),
    verb:
      entry.kind === "verb"
        ? vocabularyExplanation.shape.verb.unwrap()
        : z.null(),
  });
}
export type VocabularyCard = {
  id: string;
  lemma: string;
  level: WordLevel;
  kind: WordKind;
  reflexive: boolean;
  explanation: VocabularyExplanation;
  source: { title: string; url: string; page: number };
};

export function vocabularyPoolIds(
  entries: readonly (Pick<LexicalEntry, "id" | "level" | "kind"> &
    Partial<Pick<LexicalEntry, "lemma" | "article" | "reflexive">>)[],
  choice: WortlisteChoice,
  marked?: ReadonlySet<string>,
) {
  const terms = foldedSearch(choice.query ?? "")
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
  const article = ["der", "die", "das"].includes(terms[0] ?? "")
    ? terms.shift()
    : undefined;
  return entries
    .filter(
      (e) =>
        (choice.level === "all" || e.level === choice.level) &&
        (choice.kind === "all" || e.kind === choice.kind) &&
        (!marked || marked.has(e.id)) &&
        (!article ||
          e.article === article ||
          (!terms.length && foldedSearch(e.lemma ?? "").trim() === article)) &&
        terms.every((term) => {
          const lemma = e.lemma ?? "";
          const spelling = [e.reflexive ? "sich" : "", lemma].join(" ");
          const aliases = foldedSearch(
            spelling +
              " " +
              spelling.replace(/[äöüÄÖÜ]/gu, (letter) => asciiUmlauts[letter]!),
          );
          return aliases.includes(term);
        }),
    )
    .map((e) => e.id);
}

/** Prefer the written word itself, then its ASCII umlaut spelling; keep lexical IDs distinct. */
export function vocabularyExactIds(
  entries: readonly VocabularyPoolEntry[],
  query: string,
  allowed: ReadonlySet<string>,
) {
  const normalize = (text: string) =>
    text.normalize("NFC").toLocaleLowerCase("de").trim().replace(/\s+/gu, " ");
  const needle = normalize(query);
  if (!needle) return [];
  const literal: string[] = [],
    aliases: string[] = [];
  for (const entry of entries) {
    if (!allowed.has(entry.id)) continue;
    const forms = [
      entry.lemma,
      ...(entry.reflexive && !/^sich\s/iu.test(entry.lemma)
        ? ["sich " + entry.lemma]
        : []),
      ...(entry.article ? [entry.article + " " + entry.lemma] : []),
    ];
    if (forms.some((form) => normalize(form) === needle))
      literal.push(entry.id);
    else if (
      forms.some(
        (form) =>
          normalize(
            form
              .replace(/[äöüÄÖÜ]/gu, (letter) => asciiUmlauts[letter]!)
              .replaceAll("ß", "ss"),
          ) === needle,
      )
    )
      aliases.push(entry.id);
  }
  return literal.length ? literal : aliases;
}

export function vocabularySpeechText(card: VocabularyCard) {
  const prefix =
    card.explanation.noun?.article ??
    (card.reflexive && !card.lemma.startsWith("sich ") ? "sich" : "");
  return [prefix, card.lemma].filter(Boolean).join(" ");
}
export type WortlisteManifest = {
  hash: string;
  entries: VocabularyPoolEntry[];
  counts: Record<WordLevel, number>;
};

/** A shuffled pass visits every selected entry once before starting another. */
export function shuffleVocabulary(
  ids: readonly string[],
  previous?: string,
  random: () => number = Math.random,
) {
  const deck = [...new Set(ids)];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.max(0, Math.floor(random() * (i + 1))));
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  if (deck.length > 1 && deck[0] === previous)
    [deck[0], deck[1]] = [deck[1]!, deck[0]!];
  return deck;
}

export function validVocabularyExplanation(
  entry: LexicalEntry,
  value: VocabularyExplanation,
) {
  // Catch the observed failure in which the review translated the entire
  // Turkish teaching paragraph into German. Grammar terms may stay German;
  // this small presence check supplements, rather than certifies, language QA.
  if (
    !/[çğıİşŞ]|(?:^|[^\p{L}])(?:bu|bir|ve|ile|ise|olarak|gibi|için|kelime|fiil|isim|anlam|sonra|önce|alır|gelir|belirtir|kullanılır)(?:$|[^\p{L}])/iu.test(
      value.usageTr,
    )
  )
    return false;
  if (entry.kind === "noun") {
    if (
      !value.noun ||
      value.verb ||
      (entry.article && value.noun.article !== entry.article)
    )
      return false;
    const n = value.noun;
    if (seaSense(entry) && (n.number !== "singularOnly" || n.plural !== null))
      return false;
    if ((n.number === "regular") !== Boolean(n.plural)) return false;
  } else if (entry.kind === "verb") {
    if (!value.verb || value.noun) return false;
  } else if (value.noun || value.verb) return false;
  // The generated sentence must actually use a lexical form of the selected
  // word. Separable/irregular verbs are also checked against their source forms.
  const tokens = (s: string) =>
    s
      .normalize("NFC")
      .toLocaleLowerCase("de")
      .match(/[\p{L}]+/gu) ?? [];
  const example = new Set(tokens(value.exampleDe));
  if (entry.kind !== "verb") {
    const base = tokens(entry.lemma);
    if (base.some((w) => example.has(w))) return true;
    if (entry.kind === "noun" && value.noun?.plural) {
      const plural = tokens(value.noun.plural).filter(
        (w) => !["der", "die", "das"].includes(w),
      );
      if (plural.some((w) => example.has(w))) return true;
    }
    // Attributive adjectives need their normal endings; nouns can also appear
    // in a weak or genitive form. Reject unrelated examples, not inflection.
    return base.some(
      (w) =>
        w.length >= 4 &&
        ["e", "en", "em", "er", "es", "s", "n"].some((ending) =>
          example.has(w + ending),
        ),
    );
  }
  const forms = [
    entry.lemma,
    value.verb!.thirdPerson,
    value.verb!.past,
    value.verb!.perfect,
    ...entry.refs.map((r) => r.heading ?? r.surface ?? ""),
  ];
  const stop = new Set([
    "sich",
    "er",
    "sie",
    "es",
    "hat",
    "ist",
    "war",
    "haben",
    "sein",
    "der",
    "die",
    "das",
    "sind",
    "ein",
    "eine",
    "zu",
    "im",
    "auf",
    "aus",
    "an",
    "mit",
    "für",
    "von",
    "dem",
    "den",
    "etwas",
    "jemandem",
    "jemanden",
  ]);
  // Third-person dictionary forms alone miss ordinary first/second-person
  // examples (warten -> ich warte). This is a lexical-presence check, not a
  // replacement for the separate grammatical review of the whole sentence.
  const infinitives = tokens(entry.lemma).filter((w) =>
    /[a-zäöüß]{2,}n$/u.test(w),
  );
  const third = tokens(value.verb!.thirdPerson);
  for (const infinitive of [...infinitives]) {
    const particle = third.at(-1);
    if (
      third.length > 1 &&
      particle &&
      particle.length >= 2 &&
      infinitive.startsWith(particle) &&
      infinitive.length > particle.length + 3
    )
      infinitives.push(infinitive.slice(particle.length));
  }
  for (const infinitive of infinitives) {
    const stem = infinitive.replace(/(?:en|n)$/u, "");
    const stems = [stem];
    if (/[elr]$/u.test(stem) && /e[lr]$/u.test(stem))
      stems.push(stem.replace(/e([lr])$/u, "$1"));
    if (
      stems.some(
        (s) =>
          s.length >= 2 &&
          ["e", "st", "t", "en", "et", "est"].some((ending) =>
            example.has(s + ending),
          ),
      )
    )
      return true;
  }
  if (
    entry.lemma === "sein" &&
    [
      "bin",
      "bist",
      "ist",
      "sind",
      "seid",
      "war",
      "warst",
      "waren",
      "wart",
    ].some((w) => example.has(w))
  )
    return true;
  if (
    entry.lemma === "haben" &&
    [
      "habe",
      "hast",
      "hat",
      "haben",
      "habt",
      "hatte",
      "hattest",
      "hatten",
      "hattet",
    ].some((w) => example.has(w))
  )
    return true;
  return forms
    .flatMap(tokens)
    .some((w) => w.length >= 3 && !stop.has(w) && example.has(w));
}
