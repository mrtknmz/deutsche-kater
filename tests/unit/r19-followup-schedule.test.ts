import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  FollowupTask,
  PersonalRecord,
} from "@/lib/r19/personal-learning-types";
import type { LearningChange } from "@/lib/r19/personal-learning-store";

const m = vi.hoisted(() => ({
  read: vi.fn(),
  commit: vi.fn(),
  generate: vi.fn(),
  topic: vi.fn(),
}));
vi.mock("@/lib/r19/personal-learning-store", () => ({
  readLearningRecord: m.read,
  commitLearning: m.commit,
}));
vi.mock("@/lib/r19/personal-learning-ai", () => ({
  personalLearningTool: m.generate,
}));
vi.mock("@/lib/r19/source", () => ({
  getR19Topic: m.topic,
  R19_EDITION_ID: "edition",
}));
vi.mock("@/lib/r19/word-learning", () => ({
  learningSignature: (x: unknown) =>
    createHash("sha256").update(JSON.stringify(x)).digest("hex"),
}));
import { respondFollowup } from "@/lib/r19/targeted-learning";
import { ApiError } from "@/lib/validation/http";

const now = new Date("2026-11-09T08:00:00.000Z");
const tomorrow = new Date("2026-11-10T08:00:00.000Z").toISOString();
const source = {
  topicCode: "R19-T-005",
  sourceId: "r19-t005-n003",
  sourceHash: "a".repeat(64),
  quote: "Deshalb ana cümlenin bir ögesidir.",
};
const original = {
  source,
  sourceRefs: [source],
  originAttemptId: 17,
  objectiveCode: "R19-O-016",
  explanationTr: "Deshalb ana cümlede yer alır.",
  questions: [
    "Yağmurda evde kaldığını nasıl anlatırsın?",
    "Bir sonuca nasıl vardığını anlatabilir misin?",
  ],
  stage: 1,
  answered: 1,
  dueAt: tomorrow,
} satisfies FollowupTask;
const answer = {
  key: "task",
  requestId: "reply",
  stage: 1,
  response: "Deshalb bleibe ich zu Hause.",
  practiceOnly: false,
};
const feedback = {
  summaryTr: "Çekimli fiil, ilk öge olan deshalb'tan sonra geliyor.",
  correctedDe: answer.response,
  nextTryTr: "",
};
const rows = new Map<string, PersonalRecord<unknown>>();
const get = (kind: PersonalRecord<unknown>["kind"], key: string) =>
  rows.get(kind + ":" + key) ?? {
    kind,
    key,
    revision: 0,
    value: null,
    updatedAt: "",
  };

function saveTask(value: FollowupTask) {
  rows.set("followup:task", {
    ...get("followup", "task"),
    revision: 5,
    value,
    updatedAt: now.toISOString(),
  });
}

describe("follow-up practice and scheduled review", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(now);
    rows.clear();
    saveTask(original);
    m.topic.mockResolvedValue({
      nodes: [{ id: source.sourceId, source_sha256: source.sourceHash }],
    });
    m.generate.mockResolvedValue(feedback);
    m.read.mockImplementation(async (kind, key) => get(kind, key));
    m.commit.mockImplementation(async (changes: LearningChange[]) => {
      if (
        changes.some((c) => get(c.kind, c.key).revision !== c.expectedRevision)
      )
        throw new ApiError(
          409,
          "PERSONAL_RECORD_CHANGED",
          "Başka bir deneme kaydedildi.",
        );
      return changes.map((c) => {
        const row = {
          kind: c.kind,
          key: c.key,
          revision: c.expectedRevision + 1,
          value: c.value,
          updatedAt: new Date().toISOString(),
        };
        rows.set(c.kind + ":" + c.key, row);
        return row;
      });
    });
  });
  afterEach(() => vi.useRealTimers());
  it("preserves the exact calendar row and saves a separately recoverable early answer", async () => {
    const before = get("followup", "task");
    const input = { ...answer, practiceOnly: true };
    const practice = await respondFollowup(input);
    expect(practice.kind).toBe("workspace");
    expect(practice.practiceOnly).toBe(true);
    expect(practice.value?.response).toBe(answer.response);
    expect(get("followup", "task")).toEqual(before);
    expect(get("followup_reply", practice.key).value).toBeNull();
    vi.setSystemTime(new Date(tomorrow));
    expect(await respondFollowup(input)).toEqual(practice);
    expect(m.generate).toHaveBeenCalledTimes(1);
    expect(m.commit).toHaveBeenCalledTimes(1);
  });
  it("rejects early scheduled requests and a stale stage before generating anything", async () => {
    await expect(respondFollowup(answer)).rejects.toMatchObject({
      code: "FOLLOWUP_NOT_DUE",
    });
    await expect(
      respondFollowup({ ...answer, stage: 0 }),
    ).rejects.toMatchObject({ code: "FOLLOWUP_STAGE_CHANGED" });
    saveTask({ ...original, stage: 0, answered: 0, dueAt: now.toISOString() });
    await expect(
      respondFollowup({ ...answer, stage: 0, practiceOnly: true }),
    ).rejects.toMatchObject({ code: "FOLLOWUP_STAGE_CHANGED" });
    expect(m.generate).not.toHaveBeenCalled();
    expect(m.commit).not.toHaveBeenCalled();
  });
  it("advances after the first answer and replays its existing signature across the stage change", async () => {
    saveTask({ ...original, stage: 0, answered: 0, dueAt: now.toISOString() });
    const initial = { ...answer, stage: 0 };
    const saved = await respondFollowup(initial);
    expect(saved.value?.signature).toBe(
      createHash("sha256")
        .update(JSON.stringify([initial.key, 0, initial.response]))
        .digest("hex"),
    );
    expect(saved.task.value).toMatchObject({
      dueAt: tomorrow,
      stage: 1,
      answered: 1,
    });
    expect(await respondFollowup(initial)).toEqual(saved);
    expect(m.generate).toHaveBeenCalledTimes(1);
  });
  it("allows one due review and leaves the future review separate from exact replay", async () => {
    vi.setSystemTime(new Date(tomorrow));
    const saved = await respondFollowup(answer);
    expect(saved.kind).toBe("followup_reply");
    expect(saved.task.value).toMatchObject({
      stage: 1,
      answered: 2,
      dueAt: "2026-11-13T08:00:00.000Z",
    });
    expect(await respondFollowup(answer)).toEqual(saved);
    await expect(
      respondFollowup({ ...answer, requestId: "new" }),
    ).rejects.toMatchObject({ code: "FOLLOWUP_NOT_DUE" });
    expect(m.generate).toHaveBeenCalledTimes(1);
  });
  it("denies reuse of a saved key with another intent or text", async () => {
    await respondFollowup({ ...answer, practiceOnly: true });
    await expect(respondFollowup(answer)).rejects.toMatchObject({
      code: "REQUEST_CHANGED",
    });
    await expect(
      respondFollowup({
        ...answer,
        practiceOnly: true,
        response: "Anderer Satz.",
      }),
    ).rejects.toMatchObject({ code: "REQUEST_CHANGED" });
    expect(m.generate).toHaveBeenCalledTimes(1);
  });
  it("keeps only one calendar transition when two tabs submit the same due question", async () => {
    vi.setSystemTime(new Date(tomorrow));
    const race = await Promise.allSettled([
      respondFollowup(answer),
      respondFollowup({ ...answer, requestId: "second-tab" }),
    ]);
    expect(race.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(get("followup", "task").value).toMatchObject({
      answered: 2,
      dueAt: "2026-11-13T08:00:00.000Z",
    });
    expect(
      [...rows.keys()].filter((k) => k.startsWith("followup_reply:")),
    ).toHaveLength(1);
  });
});
