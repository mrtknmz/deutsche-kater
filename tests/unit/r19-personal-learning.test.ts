import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  nextWordState,
  sameRecallText,
  type WordCard,
} from "@/lib/r19/personal-learning-types";
const h = vi.hoisted(() => ({
  topic: vi.fn(),
  read: vi.fn(),
  commit: vi.fn(),
  ai: vi.fn(),
}));
vi.mock("@/lib/r19/source", () => ({ getR19Topic: h.topic }));
vi.mock("@/lib/r19/personal-learning-store", () => ({
  readLearningRecord: h.read,
  commitLearning: h.commit,
}));
vi.mock("@/lib/r19/personal-learning-ai", () => ({
  personalLearningTool: h.ai,
}));
import { selectionSource, wordKey, reviewWord } from "@/lib/r19/word-learning";
const source = {
  topicCode: "R19-T-001",
  sourceId: "r19-t001-n001",
  sourceHash: "a".repeat(64),
  quote: "Sie lernen Deutsch. sie lernen. lernen",
};
const state = {
  dueAt: "2026-11-07T00:00:00.000Z",
  reviews: 0,
  successes: 0,
  lastAt: null,
};
const card: WordCard = {
  phrase: "lernen",
  source,
  profile: {
    lemma: "lernen",
    meaningTr: "öğrenmek",
    type: "verb",
    article: null,
    plural: null,
    past: "lernte · hat gelernt",
    valency: null,
    explanationTr: "Bir şeyi öğrenmek.",
    exampleDe: "Wir lernen Deutsch.",
  },
  favorite: false,
  states: { recognition: state, writing: state, usage: state },
  nextReviewAt: state.dueAt,
  searchText: "lernen ogrenmek",
};
const record = {
  kind: "word",
  key: "w-" + "a".repeat(28),
  value: card,
  revision: 8,
  updatedAt: state.dueAt,
};
beforeEach(() => {
  vi.resetAllMocks();
  h.topic.mockResolvedValue({
    title: "Ana cümle",
    nodes: [
      {
        id: source.sourceId,
        source_sha256: source.sourceHash,
        tree: {
          type: "paragraph",
          children: [{ type: "text", value: source.quote }],
        },
      },
    ],
  });
  h.read.mockImplementation(async (kind, key) => ({
    kind,
    key,
    value: kind === "word" ? card : null,
    revision: kind === "word" ? 8 : 0,
    updatedAt: state.dueAt,
  }));
  h.commit.mockImplementation(async (changes) =>
    changes.map((c: object) => ({ ...c, revision: 9, updatedAt: state.dueAt })),
  );
});
describe("personal word recall is independent of canonical mastery", () => {
  it("retains case and umlauts, but normalizes composition and whitespace", () => {
    expect(sameRecallText("  scho\u0308n  ")).toBe("schön");
    expect(sameRecallText("Sie")).not.toBe(sameRecallText("sie"));
    expect(sameRecallText("schon")).not.toBe(sameRecallText("schön"));
    expect(wordKey(source, "Sie")).not.toBe(wordKey(source, "sie"));
  });
  it("starts a forgotten item after ten minutes, without changing other modes", () => {
    const at = new Date("2026-11-07T10:00:00Z");
    expect(nextWordState({ ...state, successes: 3 }, 0, at)).toMatchObject({
      successes: 0,
      reviews: 1,
      dueAt: "2026-11-07T10:10:00.000Z",
    });
    expect(nextWordState(state, 3, at).dueAt).toBe("2026-11-08T10:00:00.000Z");
  });
  it("refuses a phrase outside its current source and a stale source before AI work", async () => {
    await expect(
      selectionSource(source.topicCode, source.sourceId, "Fremder Satz"),
    ).rejects.toMatchObject({ status: 400 });
    h.topic.mockResolvedValue({
      nodes: [
        {
          id: source.sourceId,
          source_sha256: "b".repeat(64),
          tree: {
            type: "paragraph",
            children: [{ type: "text", value: source.quote }],
          },
        },
      ],
    });
    await expect(
      reviewWord({
        key: record.key,
        mode: "usage",
        response: "Wir lernen",
        rating: 3,
        requestId: "event",
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(h.ai).not.toHaveBeenCalled();
    expect(h.commit).not.toHaveBeenCalled();
  });
  it("records a wrong spelling atomically, without letting the self-rating make it correct", async () => {
    const saved = await reviewWord({
      key: record.key,
      mode: "writing",
      response: "Lernen",
      rating: 3,
      requestId: "event",
    });
    expect(saved.value).toMatchObject({
      correct: false,
      rating: 0,
      mode: "writing",
    });
    const changes = h.commit.mock.calls[0]![0];
    expect(changes.map((c: { kind: string }) => c.kind)).toEqual([
      "word",
      "word_review",
    ]);
    expect(changes[0].value.states.recognition).toEqual(state);
    expect(h.ai).not.toHaveBeenCalled();
  });
  it("replays a completed event without asking the AI again or advancing recall twice", async () => {
    const first = await reviewWord({
      key: record.key,
      mode: "writing",
      response: "lernen",
      rating: 2,
      requestId: "event",
    });
    h.read.mockResolvedValue(first);
    const second = await reviewWord({
      key: record.key,
      mode: "writing",
      response: "lernen",
      rating: 2,
      requestId: "event",
    });
    expect(second).toEqual(first);
    expect(h.commit).toHaveBeenCalledOnce();
    await expect(
      reviewWord({
        key: record.key,
        mode: "writing",
        response: "andere",
        rating: 2,
        requestId: "event",
      }),
    ).rejects.toMatchObject({ status: 409 });
  });
  it("keeps open usage feedback formative and uses only the user's recall rating", async () => {
    h.ai.mockResolvedValue({
      summaryTr: "Cümlen doğru kurulmuş.",
      correctedDe: "Wir lernen Deutsch.",
      nextTryTr: "Bir zaman ifadesi ekleyebilirsin.",
    });
    const result = await reviewWord({
      key: record.key,
      mode: "usage",
      response: "Wir lernen Deutsch.",
      rating: 1,
      requestId: "event",
    });
    expect(result.value).toMatchObject({ correct: null, rating: 1 });
    expect(h.ai).toHaveBeenCalledWith(
      "r19_word_usage",
      expect.anything(),
      expect.objectContaining({ passage: source.quote }),
      expect.any(String),
      undefined,
    );
    expect(h.commit.mock.calls[0]![0][0].value.states.writing).toEqual(state);
  });
});
