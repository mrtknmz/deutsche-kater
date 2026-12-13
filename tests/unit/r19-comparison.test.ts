import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { comparisons } from "@/lib/r19/comparison-content";
import {
  comparisonSourceLock,
  reviewedComparisonHash,
} from "@/lib/r19/comparison-source-lock";
import {
  distinctComparisonExamples,
  novelComparisonExamples,
  freshComparisonExamples,
  comparisonExamples,
  correctComparisonConstructions,
} from "@/lib/r19/comparison-types";
const h = vi.hoisted(() => ({
  topic: vi.fn(),
  catalog: vi.fn(),
  errors: vi.fn(),
  read: vi.fn(),
  commit: vi.fn(),
  ai: vi.fn(),
}));
vi.mock("@/lib/r19/source", () => ({
  getR19Topic: h.topic,
  getR19Catalog: h.catalog,
}));
vi.mock("@/lib/db/queries", () => ({ getErrors: h.errors }));
vi.mock("@/lib/r19/personal-learning-store", () => ({
  readLearningRecord: h.read,
  commitLearning: h.commit,
}));
vi.mock("@/lib/r19/personal-learning-ai", () => ({
  personalLearningTool: h.ai,
}));
import {
  comparisonMaterial,
  comparisonRecommendations,
  getComparisonCache,
  prepareComparison,
} from "@/lib/r19/comparison-learning";
const corpus = JSON.parse(
  readFileSync(
    new URL("../../content/r19/corpus.json", import.meta.url),
    "utf8",
  ),
);
const requestId = "11111111-1111-4111-8111-111111111111",
  pairId = "obwohl-trotzdem";
const examples = {
  situations: [
    {
      contextTr: "Yağmurda yürüyüş",
      leftDe: "Obwohl es regnet, geht Nora spazieren.",
      leftTr: "Yağmur yağmasına rağmen Nora yürüyüşe çıkıyor.",
      rightDe: "Es regnet; trotzdem geht Nora spazieren.",
      rightTr: "Yağmur yağıyor; yine de Nora yürüyüşe çıkıyor.",
      explanationTr:
        "Obwohl yan cümle kurar; trotzdem ise burada ana cümlenin ilk alanındadır.",
    },
    {
      contextTr: "Yoğun bir gün",
      leftDe: "Obwohl er müde ist, liest er weiter.",
      leftTr: "Yorgun olmasına rağmen okumaya devam ediyor.",
      rightDe: "Er ist müde; trotzdem liest er weiter.",
      rightTr: "Yorgun; yine de okumaya devam ediyor.",
      explanationTr: "Aynı karşıtlık iki farklı cümle kuruluşuyla anlatılıyor.",
    },
  ],
};
beforeEach(() => {
  vi.resetAllMocks();
  h.topic.mockImplementation(async (code) =>
    structuredClone(
      corpus.topics.find((t: { code: string }) => t.code === code),
    ),
  );
  h.catalog.mockResolvedValue({
    topics: [{ code: "R19-T-092", objectives: [{ id: "own-goal" }] }],
  });
  h.errors.mockResolvedValue([]);
  h.read.mockResolvedValue({ value: null, revision: 0 });
  h.ai.mockResolvedValue(examples);
  h.commit.mockImplementation(async (changes) =>
    changes.map((c: object) => ({ ...c, revision: 3 })),
  );
});
describe("source-bound comparison teaching", () => {
  it("requires both constructions in each individual situation", () => {
    expect(correctComparisonConstructions("obwohl-trotzdem", examples)).toBe(
      true,
    );
    const wronglyGrouped = {
      situations: [
        {
          contextTr: "İki olumsuzluk",
          leftDe: "Das ist nicht mein Buch.",
          leftTr: "Bu benim kitabım değil.",
          rightDe: "Er kommt heute nicht.",
          rightTr: "Bugün gelmiyor.",
        },
        {
          contextTr: "İki eksiklik",
          leftDe: "Ich habe kein Brot.",
          leftTr: "Ekmeğim yok.",
          rightDe: "Er hat keinen Bruder.",
          rightTr: "Erkek kardeşi yok.",
        },
      ],
    };
    expect(correctComparisonConstructions("nicht-kein", wronglyGrouped)).toBe(
      false,
    );
    expect(
      correctComparisonConstructions("nicht-kein", {
        situations: wronglyGrouped.situations.map((s) => ({
          ...s,
          leftDe: "Das ist nicht mein Mantel.",
          rightDe: "Ich habe keinen Mantel.",
        })),
      }),
    ).toBe(true);
  });
  it("keeps legacy cache readable while rejecting copied source sentences and oversized new headings", () => {
    expect(novelComparisonExamples(examples, [])).toBe(true);
    expect(
      novelComparisonExamples(examples, [
        "Obwohl es regnet, geht Nora spazieren.",
      ]),
    ).toBe(false);
    expect(
      novelComparisonExamples(examples, [
        "OBWOHL ES REGNET — GEHT NORA SPAZIEREN!",
      ]),
    ).toBe(false);
    const long = {
      situations: examples.situations.map((s) => ({
        ...s,
        contextTr: "Uzun bir başlık ".repeat(20),
      })),
    };
    expect(comparisonExamples.safeParse(long).success).toBe(true);
    expect(freshComparisonExamples.safeParse(long).success).toBe(false);
  });
  it("binds all eight authored distinctions to their exact current source passages", async () => {
    expect(new Set(comparisons.map((c) => c.id)).size).toBe(8);
    for (const pair of comparisons) {
      const m = await comparisonMaterial(pair.id);
      expect(m.passages.length).toBeGreaterThan(0);
      for (const source of m.passages)
        expect(
          reviewedComparisonHash(
            source.sourceId,
            comparisonSourceLock[source.topicCode]![source.sourceId]!,
            source.sourceHash,
          ),
        ).toBe(true);
      expect(pair.intro.length).toBeGreaterThan(70);
    }
  });
  it("accepts the exact revised connector passage and invalidates examples generated from the previous passage", async () => {
    const pair = comparisons.find(({ id }) => id === "als-wenn")!;
    const current = await comparisonMaterial(pair.id);
    const code = "R19-T-093",
      id = "r19-t093-n002";
    const revised =
      "728e096f955907d34d97ea0c358edf581f62291ae77ca8e07f397d4b05bde81c";
    const original = comparisonSourceLock[code]![id]!;
    expect(reviewedComparisonHash(id, original, revised)).toBe(true);
    expect(current.passages.find((p) => p.sourceId === id)?.sourceHash).toBe(
      revised,
    );
    expect(reviewedComparisonHash("r19-t093-n001", original, revised)).toBe(
      false,
    );
    h.topic.mockImplementation(async (c) => {
      const topic = structuredClone(
        corpus.topics.find((t: { code: string }) => t.code === c),
      );
      if (c === code)
        topic.nodes.find(
          (node: { id: string }) => node.id === id,
        ).source_sha256 = original;
      return topic;
    });
    const previous = await comparisonMaterial(pair.id);
    expect(previous.passages.find((p) => p.sourceId === id)?.sourceHash).toBe(
      original,
    );
    expect(current.sourceHash).not.toBe(previous.sourceHash);
  });
  it("rejects unknown pairs and a changed passage before model or personal-record access", async () => {
    await expect(comparisonMaterial("unknown")).rejects.toMatchObject({
      status: 404,
    });
    h.topic.mockImplementation(async (code) => {
      const topic = structuredClone(
        corpus.topics.find((t: { code: string }) => t.code === code),
      );
      topic.nodes[0].source_sha256 = "0".repeat(64);
      return topic;
    });
    await expect(
      prepareComparison({ pairId, requestId, expectedRevision: 0 }),
    ).rejects.toMatchObject({ status: 409 });
    expect(h.ai).not.toHaveBeenCalled();
    expect(h.read).not.toHaveBeenCalled();
  });
  it("uses only real unresolved error categories to recommend comparisons", async () => {
    expect((await comparisonRecommendations()).some((r) => r.related)).toBe(
      false,
    );
    h.errors.mockResolvedValue([
      { objective_id: "own-goal", resolved_at: null },
    ]);
    expect((await comparisonRecommendations())[0]).toMatchObject({
      pair: { id: pairId },
      related: true,
    });
    h.errors.mockResolvedValue([
      { objective_id: "own-goal", resolved_at: "2026-01-01" },
    ]);
    expect((await comparisonRecommendations()).some((r) => r.related)).toBe(
      false,
    );
  });
  it("persists only a private workspace example, replays once, and never writes mastery or a study schedule", async () => {
    const saved = await prepareComparison({
      pairId,
      requestId,
      expectedRevision: 0,
    });
    expect(saved.value?.situations).toHaveLength(2);
    expect(h.commit.mock.calls[0]![0]).toHaveLength(1);
    expect(h.commit.mock.calls[0]![0][0]).toMatchObject({
      kind: "workspace",
      key: "comparison:" + pairId,
    });
    h.read.mockResolvedValue(saved);
    expect(
      await prepareComparison({ pairId, requestId, expectedRevision: 0 }),
    ).toEqual(saved);
    expect(h.ai).toHaveBeenCalledTimes(2);
    expect(h.commit).toHaveBeenCalledOnce();
  });
  it("keeps revision conflicts ahead of the model call and hides examples bound to an older source", async () => {
    const saved = await prepareComparison({
      pairId,
      requestId,
      expectedRevision: 0,
    });
    h.ai.mockClear();
    h.read.mockResolvedValue(saved);
    await expect(
      prepareComparison({
        pairId,
        requestId: "22222222-2222-4222-8222-222222222222",
        expectedRevision: 0,
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(h.ai).not.toHaveBeenCalled();
    h.read.mockResolvedValue({
      ...saved,
      value: { ...saved.value, sourceHash: "0".repeat(64) },
    });
    expect(await getComparisonCache(pairId)).toEqual({
      revision: saved.revision,
      value: null,
    });
  });
  it("rejects duplicated situations and preserves a previously saved example when the provider fails", async () => {
    expect(distinctComparisonExamples(examples)).toBe(true);
    expect(
      distinctComparisonExamples({
        situations: [examples.situations[0]!, examples.situations[0]!],
      }),
    ).toBe(false);
    const saved = await prepareComparison({
      pairId,
      requestId,
      expectedRevision: 0,
    });
    h.read.mockResolvedValue(saved);
    h.commit.mockClear();
    h.ai.mockRejectedValue(Error("unavailable"));
    await expect(
      prepareComparison({
        pairId,
        requestId: "22222222-2222-4222-8222-222222222222",
        expectedRevision: saved.revision,
      }),
    ).rejects.toThrow("unavailable");
    expect(h.commit).not.toHaveBeenCalled();
    expect((await getComparisonCache(pairId)).value).toEqual(saved.value);
  });
});
