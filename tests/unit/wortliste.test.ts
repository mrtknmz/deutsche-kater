import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  vocabularyEntries,
  vocabularyHash,
  vocabularyManifest,
  vocabularySources,
} from "@/lib/wortliste/source";
import {
  shuffleVocabulary,
  validVocabularyExplanation,
  vocabularyExplanation,
  vocabularyToolSchema,
  vocabularyPoolIds,
  vocabularyExactIds,
  vocabularySpeechText,
  vocabularyIssueMessage,
  type LexicalEntry,
} from "@/lib/wortliste/types";
import { studyReturnPath } from "@/lib/auth/return-path";
const noun: LexicalEntry = {
  id: "g-" + "a".repeat(20),
  lemma: "Buch",
  article: "das",
  reflexive: false,
  kind: "noun",
  level: "A1",
  refs: [],
};
const profile = {
  meaningTr: "kitap",
  exampleDe: "Auf dem Tisch liegt ein Buch.",
  exampleTr: "Masanın üstünde bir kitap duruyor.",
  usageTr: "Buch bir kitabı, Bücher ise birden fazla kitabı anlatır.",
  noun: {
    article: "das" as const,
    plural: "die Bücher",
    number: "regular" as const,
    noteTr: null,
  },
  verb: null,
};
describe("source-bound Wortliste pool and learning cards", () => {
  it("keeps intentional Turkish failures but translates browser/network failure messages", () => {
    expect(
      vocabularyIssueMessage(new Error("Ses hazırlanamadı."), "fallback"),
    ).toBe("Ses hazırlanamadı.");
    for (const error of [
      new TypeError("Failed to fetch"),
      new DOMException("Unsupported source", "NotSupportedError"),
      new SyntaxError("Unexpected token"),
    ])
      expect(vocabularyIssueMessage(error, "Ses oynatılamadı.")).toBe(
        "Ses oynatılamadı.",
      );
  });
  it("combines marked words with level and type filters without inventing a lesson score", () => {
    const entries = [
      { id: "a", level: "A1" as const, kind: "noun" as const },
      { id: "b", level: "B2" as const, kind: "verb" as const },
      { id: "c", level: "B2" as const, kind: "noun" as const },
    ];
    expect(
      vocabularyPoolIds(entries, { level: "all", kind: "all" }, new Set()),
    ).toEqual([]);
    expect(
      vocabularyPoolIds(
        entries,
        { level: "B2", kind: "all" },
        new Set(["a", "b"]),
      ),
    ).toEqual(["b"]);
    expect(
      vocabularyPoolIds(
        entries,
        { level: "B2", kind: "noun" },
        new Set(["a", "b"]),
      ),
    ).toEqual([]);
    expect(vocabularyPoolIds(entries, { level: "all", kind: "all" })).toEqual([
      "a",
      "b",
      "c",
    ]);
  });
  it("reads the actual German noun article or reflexive word without a Turkish meaning or heading", () => {
    const card = {
      id: noun.id,
      lemma: noun.lemma,
      level: noun.level,
      kind: noun.kind,
      reflexive: false,
      explanation: profile,
      source: { title: "Goethe", url: "https://www.goethe.de/", page: 1 },
    };
    expect(vocabularySpeechText(card)).toBe("das Buch");
    expect(
      vocabularySpeechText({
        ...card,
        lemma: "befassen",
        kind: "verb",
        reflexive: true,
        explanation: { ...profile, noun: null },
      }),
    ).toBe("sich befassen");
    expect(
      vocabularySpeechText({
        ...card,
        lemma: "sich freuen",
        kind: "verb",
        reflexive: true,
        explanation: { ...profile, noun: null },
      }),
    ).toBe("sich freuen");
  });
  it("keeps four independently sourced levels and exact page/hash provenance without exam sentences", () => {
    expect(vocabularyHash).toMatch(/^[a-f0-9]{64}$/u);
    expect(vocabularyEntries.length).toBeGreaterThan(3000);
    expect(new Set(vocabularyEntries.map((e) => e.id)).size).toBe(
      vocabularyEntries.length,
    );
    const sources = new Map(vocabularySources.map((s) => [s.id, s]));
    for (const entry of vocabularyEntries) {
      expect(entry.lemma).not.toMatch(/herzlich heute|allallein|letzt?die/u);
      expect(entry.id).toMatch(/^g-[a-f0-9]{20}$/u);
      expect(entry.refs.length).toBeGreaterThan(0);
      for (const ref of entry.refs) {
        expect(sources.get(ref.source)?.sha256).toMatch(/^[a-f0-9]{64}$/u);
        expect(ref.page).toBeGreaterThan(0);
      }
      if (entry.level === "B2")
        expect(entry.refs.every((r) => r.source.startsWith("b2-"))).toBe(true);
      if (entry.kind === "noun")
        expect(entry.article).toMatch(/^(der|die|das)$/u);
    }
    const manifest = vocabularyManifest();
    expect(Object.keys(manifest.counts)).toEqual(["A1", "A2", "B1", "B2"]);
    expect(Object.values(manifest.counts).every((c) => c > 100)).toBe(true);
    expect(manifest.entries.map((e) => e.lemma)).toEqual(
      vocabularyEntries.map((e) => e.lemma),
    );
    // Lookup metadata is member-readable; publisher refs and generated prose stay off the initial payload.
    expect(
      manifest.entries.every((e) => !("refs" in e) && !("explanation" in e)),
    ).toBe(true);
    expect(studyReturnPath("/wortliste")).toBe("/wortliste");
    const raw = readFileSync(
      new URL("../../content/wortliste/bank.json", import.meta.url),
      "utf8",
    );
    expect(raw).not.toContain("exampleDe");
  });
  it("preserves gender homographs and German umlauts instead of folding their lexical identity", () => {
    const words = vocabularyEntries.filter((e) => e.lemma === "See");
    expect(new Set(words.map((e) => e.article)).size).toBeGreaterThanOrEqual(2);
    expect(vocabularyEntries.some((e) => e.lemma === "schön")).toBe(true);
    expect(vocabularyEntries.some((e) => e.lemma === "schon")).toBe(true);
    expect(vocabularyEntries.find((e) => e.lemma === "offen")?.kind).toBe(
      "other",
    );
    expect(vocabularyEntries.find((e) => e.lemma === "helfen")?.kind).toBe(
      "verb",
    );
  });
  it("looks up source words with German aliases while keeping article, level, type and personal-pool boundaries", () => {
    const entries = [
      { ...noun, id: "book", lemma: "Schüler" },
      { ...noun, id: "lake", lemma: "See", article: "der" as const },
      {
        ...noun,
        id: "sea",
        lemma: "See",
        article: "die" as const,
        level: "B2" as const,
      },
      {
        ...noun,
        id: "reflexive",
        lemma: "befassen",
        article: null,
        kind: "verb" as const,
        reflexive: true,
        level: "B2" as const,
      },
    ];
    const all = { level: "all" as const, kind: "all" as const };
    expect(vocabularyPoolIds(entries, { ...all, query: "SCHUELER" })).toEqual([
      "book",
    ]);
    expect(vocabularyPoolIds(entries, { ...all, query: "schuler" })).toEqual([
      "book",
    ]);
    expect(vocabularyPoolIds(entries, { ...all, query: "der See" })).toEqual([
      "lake",
    ]);
    expect(
      vocabularyPoolIds(
        entries,
        { ...all, query: "die See" },
        new Set(["lake"]),
      ),
    ).toEqual([]);
    expect(
      vocabularyPoolIds(entries, { ...all, query: "sich befassen" }),
    ).toEqual(["reflexive"]);
    expect(
      vocabularyPoolIds(entries, {
        level: "A1",
        kind: "all",
        query: "befassen",
      }),
    ).toEqual([]);
    expect(
      vocabularyPoolIds(entries, { ...all, query: "zzzznichtvorhanden" }),
    ).toEqual([]);
    expect(vocabularyPoolIds(entries, { ...all, query: "  " })).toHaveLength(4);
  });
  it("keeps the standalone der entry reachable while retaining the article pool and private filters", () => {
    const all = { level: "all" as const, kind: "all" as const, query: "der" };
    const word = vocabularyEntries.find(
      (e) => e.lemma === "der" && e.kind === "other",
    )!;
    expect(word).toBeTruthy();
    const ids = vocabularyPoolIds(vocabularyEntries, all);
    expect(ids).toContain(word.id);
    expect(
      ids.some(
        (id) => vocabularyEntries.find((e) => e.id === id)?.article === "der",
      ),
    ).toBe(true);
    expect(
      vocabularyExactIds(vocabularyEntries, "DER", new Set(ids)),
    ).toContain(word.id);
    expect(
      vocabularyPoolIds(vocabularyEntries, { ...all, kind: "noun" }),
    ).not.toContain(word.id);
    expect(vocabularyPoolIds(vocabularyEntries, all, new Set())).toEqual([]);
  });
  it("prioritizes exact German spelling without merging homographs or bypassing the selected pool", () => {
    const entries = [
      {
        id: "umlaut",
        lemma: "schön",
        article: null,
        reflexive: false,
        level: "B1" as const,
        kind: "other" as const,
      },
      {
        id: "plain",
        lemma: "schon",
        article: null,
        reflexive: false,
        level: "A1" as const,
        kind: "other" as const,
      },
      {
        id: "lake",
        lemma: "See",
        article: "der" as const,
        reflexive: false,
        level: "A1" as const,
        kind: "noun" as const,
      },
      {
        id: "sea",
        lemma: "See",
        article: "die" as const,
        reflexive: false,
        level: "B1" as const,
        kind: "noun" as const,
      },
    ];
    const allowed = new Set(entries.map((e) => e.id));
    expect(vocabularyExactIds(entries, "SCHON", allowed)).toEqual(["plain"]);
    expect(vocabularyExactIds(entries, "schoen", allowed)).toEqual(["umlaut"]);
    expect(vocabularyExactIds(entries, "See", allowed)).toEqual([
      "lake",
      "sea",
    ]);
    expect(vocabularyExactIds(entries, " der   See ", allowed)).toEqual([
      "lake",
    ]);
    expect(vocabularyExactIds(entries, "See", new Set(["sea"]))).toEqual([
      "sea",
    ]);
    expect(vocabularyExactIds(entries, "", allowed)).toEqual([]);
  });
  it("keeps the sea sense singular without removing the lake's attested plural", () => {
    const sea = vocabularyEntries.find(
      (e) => e.lemma === "See" && e.article === "die",
    )!;
    const lake = vocabularyEntries.find(
      (e) => e.lemma === "See" && e.article === "der",
    )!;
    const explanation = {
      meaningTr: "deniz",
      exampleDe: "Die See ist heute ruhig.",
      exampleTr: "Deniz bugün sakin.",
      usageTr: "Deniz anlamındaki die See tekil kullanılır.",
      noun: {
        article: "die" as const,
        number: "singularOnly" as const,
        plural: null,
        noteTr: null,
      },
      verb: null,
    };
    const wrong = {
      ...explanation,
      noun: {
        ...explanation.noun,
        number: "regular" as const,
        plural: "die Seen",
      },
    };
    expect(vocabularyToolSchema(sea).safeParse(wrong).success).toBe(false);
    expect(validVocabularyExplanation(sea, wrong)).toBe(false);
    expect(vocabularyToolSchema(sea).safeParse(explanation).success).toBe(true);
    expect(validVocabularyExplanation(sea, explanation)).toBe(true);
    const lakeExplanation = {
      ...wrong,
      meaningTr: "göl",
      exampleDe: "Der See ist heute ruhig.",
      exampleTr: "Göl bugün sakin.",
      noun: { ...wrong.noun, article: "der" as const },
    };
    expect(vocabularyToolSchema(lake).safeParse(lakeExplanation).success).toBe(
      true,
    );
    expect(validVocabularyExplanation(lake, lakeExplanation)).toBe(true);
  });
  it("visits each selected word once per pass and avoids the same word at the next boundary", () => {
    for (const random of [() => 0, () => 0.3, () => 0.999]) {
      const ids = ["a", "b", "c", "d"];
      const deck = shuffleVocabulary(ids, "a", random);
      expect(new Set(deck)).toEqual(new Set(ids));
      expect(deck).toHaveLength(4);
      expect(deck[0]).not.toBe("a");
    }
    expect(shuffleVocabulary([])).toEqual([]);
    expect(shuffleVocabulary(["a"], "a")).toEqual(["a"]);
  });
  it("rejects gender, word type, plural and unrelated-example mismatches before publishing a card", () => {
    const value = vocabularyExplanation.parse(profile);
    expect(validVocabularyExplanation(noun, value)).toBe(true);
    expect(
      validVocabularyExplanation(noun, {
        ...value,
        noun: { ...value.noun!, article: "der" },
      }),
    ).toBe(false);
    expect(
      validVocabularyExplanation(noun, {
        ...value,
        noun: { ...value.noun!, plural: null },
      }),
    ).toBe(false);
    expect(validVocabularyExplanation(noun, { ...value, noun: null })).toBe(
      false,
    );
    expect(
      validVocabularyExplanation(noun, {
        ...value,
        exampleDe: "Heute scheint die Sonne.",
      }),
    ).toBe(false);
  });
  it("accepts an actual plural and a normally inflected adjective in its example", () => {
    expect(
      validVocabularyExplanation(noun, {
        ...profile,
        exampleDe: "Die Bücher liegen auf dem Tisch.",
      }),
    ).toBe(true);
    const adjective = {
      ...noun,
      lemma: "ansehnlich",
      article: null,
      kind: "other" as const,
    };
    expect(
      validVocabularyExplanation(adjective, {
        ...profile,
        noun: null,
        exampleDe: "Sie spendete eine ansehnliche Summe.",
      }),
    ).toBe(true);
    expect(
      validVocabularyExplanation(adjective, {
        ...profile,
        noun: null,
        exampleDe: "Sie spendete viel Geld.",
      }),
    ).toBe(false);
  });
  it("does not publish an entirely German paragraph in the Turkish explanation", () => {
    expect(
      validVocabularyExplanation(noun, {
        ...profile,
        usageTr: "Das Wort wird im Deutschen häufig im Singular verwendet.",
      }),
    ).toBe(false);
    expect(
      validVocabularyExplanation(noun, {
        ...profile,
        usageTr: "Almancada bu isim sayılabilen nesneleri anlatır.",
      }),
    ).toBe(true);
  });
  it("handles plural-only and singular-only senses without inventing a plural", () => {
    expect(
      validVocabularyExplanation(noun, {
        ...profile,
        noun: {
          article: "das",
          plural: null,
          number: "singularOnly",
          noteTr: "Bu anlamda çoğulu kullanılmaz.",
        },
      }),
    ).toBe(true);
    const clothes = { ...noun, lemma: "Leute", article: "die" as const };
    expect(
      validVocabularyExplanation(clothes, {
        ...profile,
        exampleDe: "Die Leute warten vor dem Haus.",
        noun: {
          article: "die",
          plural: null,
          number: "pluralOnly",
          noteTr: null,
        },
      }),
    ).toBe(true);
  });
  it("accepts a separable irregular verb in context and distinguishes a governed preposition from a direct object", () => {
    const entry = {
      ...noun,
      lemma: "teilnehmen",
      article: null,
      kind: "verb" as const,
      refs: [
        {
          source: "b1",
          page: 85,
          heading: "teilnehmen, nimmt teil, nahm teil, hat teilgenommen",
        },
      ],
    };
    const value = vocabularyExplanation.parse({
      ...profile,
      exampleDe: "Nora nimmt morgen an einem Kurs teil.",
      noun: null,
      verb: {
        patternDe: "an etwas (Dativ) teilnehmen",
        noteTr:
          "An edatından sonra Dativ gelir; burada doğrudan Akkusativ nesnesi yoktur.",
        thirdPerson: "nimmt teil",
        past: "nahm teil",
        perfect: "hat teilgenommen",
        prepositions: [
          {
            preposition: "an",
            case: "Dativ",
            patternDe: "an einem Kurs teilnehmen",
            meaningTr: "bir kursa katılmak",
          },
        ],
      },
    });
    expect(validVocabularyExplanation(entry, value)).toBe(true);
    expect(
      validVocabularyExplanation(entry, {
        ...value,
        exampleDe: "Sie kauft heute Brot.",
      }),
    ).toBe(false);
  });
  it("keeps correctly inflected first-person examples instead of requiring a dictionary's third person", () => {
    const samples = [
      ["warten", "wartet", "Ich warte auf den Bus."],
      ["arbeiten", "arbeitet", "Du arbeitest heute zu Hause."],
      ["helfen", "hilft", "Ich helfe meiner Nachbarin."],
      ["teilnehmen", "nimmt teil", "Ich nehme an einem Kurs teil."],
      ["Rad fahren", "fährt Rad", "Ich fahre mit dem Rad zur Arbeit."],
      ["sein", "ist", "Ich bin müde."],
      ["haben", "hat", "Du hast Zeit."],
    ];
    for (const [lemma, thirdPerson, exampleDe] of samples) {
      const entry = {
        ...noun,
        lemma: lemma!,
        kind: "verb" as const,
        article: null,
      };
      const card = {
        ...profile,
        exampleDe: exampleDe!,
        noun: null,
        verb: {
          patternDe: lemma!,
          noteTr: "Seçilen anlam.",
          thirdPerson: thirdPerson!,
          past: "",
          perfect: "",
          prepositions: [],
        },
      };
      expect(validVocabularyExplanation(entry, card), lemma).toBe(true);
      expect(
        validVocabularyExplanation(entry, {
          ...card,
          exampleDe: "Nora kauft heute Brot.",
        }),
        lemma,
      ).toBe(false);
    }
  });
});
