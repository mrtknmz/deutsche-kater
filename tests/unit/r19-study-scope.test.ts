import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  resolveStudyScope,
  scopeFromParams,
  studyScope,
} from "@/lib/r19/study-selection";
import {
  studySession,
  type StudySession,
} from "@/lib/r19/personal-learning-types";
import type { R19Catalog } from "@/lib/r19/types";
const h = vi.hoisted(() => ({
  catalog: vi.fn(),
  due: vi.fn(),
  errors: vi.fn(),
  today: vi.fn(),
  list: vi.fn(),
  read: vi.fn(),
  commit: vi.fn(),
  practice: vi.fn(),
}));
vi.mock("@/lib/r19/source", () => ({
  getR19Catalog: h.catalog,
  getR19Practice: h.practice,
  R19_EDITION_ID: "edition",
}));
vi.mock("@/lib/db/queries", () => ({
  getDue: h.due,
  getErrors: h.errors,
  getToday: h.today,
}));
vi.mock("@/lib/r19/personal-learning-store", () => ({
  listLearningRecords: h.list,
  readLearningRecord: h.read,
  commitLearning: h.commit,
}));
vi.mock("@/lib/auth/member", () => ({ getMember: vi.fn() }));
vi.mock("@/lib/r19/practice", () => ({ checkedR19Activity: vi.fn() }));
import { activeStudySession, startStudySession } from "@/lib/r19/study-session";
const catalog = {
  chapters: [
    { id: "r19-c01", title: "İlk bölüm", order: 1 },
    { id: "r19-c02", title: "İkinci bölüm", order: 2 },
  ],
  topics: [
    {
      code: "R19-T-001",
      chapter_id: "r19-c01",
      title: "V2",
      objectives: [{ id: "g1", code: "R19-O-001" }],
    },
    {
      code: "R19-T-002",
      chapter_id: "r19-c01",
      title: "Ögeler",
      objectives: [{ id: "g2", code: "R19-O-002" }],
    },
    {
      code: "R19-T-003",
      chapter_id: "r19-c02",
      title: "Olumsuzluk",
      objectives: [{ id: "g3", code: "R19-O-003" }],
    },
  ],
} as unknown as R19Catalog;
const base = {
  requestId: "request",
  count: 10,
  mode: "mixed" as const,
  replace: false,
};
beforeEach(() => {
  vi.resetAllMocks();
  h.catalog.mockResolvedValue(catalog);
  h.due.mockResolvedValue([{ topic_code: "R19-O-003" }]);
  h.errors.mockResolvedValue([{ objective_id: "g3" }]);
  h.today.mockResolvedValue({ daily_study_plan_items: [] });
  h.read.mockResolvedValue({ value: null, revision: 0 });
  h.list.mockResolvedValue({ entries: [] });
  h.commit.mockImplementation(async (changes) =>
    changes.map((c: object) => ({ ...c, revision: 1 })),
  );
  h.practice.mockImplementation(async (code) => ({
    objective: { code, title: code },
    eligibility: { unlock_state: "OPEN" },
    exercises: [
      { code: code + "-e1", content_sha256: "a".repeat(64) },
      { code: code + "-e2", content_sha256: "b".repeat(64) },
    ],
  }));
});
describe("scope-bound persistent practice", () => {
  it("rejects unknown scope fields and unknown catalog entries; parses deep links without silently falling back", () => {
    expect(
      studyScope.safeParse({
        kind: "topic",
        topicCode: "R19-T-001",
        chapterId: "r19-c02",
      }).success,
    ).toBe(false);
    expect(() => scopeFromParams({ topic: "garbage" })).toThrow();
    expect(() =>
      resolveStudyScope({ kind: "chapter", chapterId: "r19-c99" }, catalog),
    ).toThrow();
  });
  it("keeps chapter exercises inside the chosen chapter before applying the requested limit", async () => {
    const saved = await startStudySession({
      ...base,
      scope: { kind: "chapter", chapterId: "r19-c01" },
    });
    const run = saved.value as StudySession;
    expect(run.items).toHaveLength(4);
    expect(new Set(run.items.map((i) => i.topicCode))).toEqual(
      new Set(["R19-T-001", "R19-T-002"]),
    );
    expect(h.practice.mock.calls.map((a) => a[0])).not.toContain("R19-O-003");
    expect(run).toMatchObject({
      scope: { kind: "chapter", chapterId: "r19-c01" },
      requestedCount: 10,
      mode: "mixed",
    });
  });
  it("filters words and transfer records at query time and verifies their scope again before mixing", async () => {
    const state = { dueAt: "2020-01-01" };
    h.list.mockImplementation(async (kind) => ({
      entries:
        kind === "session"
          ? []
          : ["R19-T-001", "R19-T-003"].map((code, i) => ({
              key: "key" + i,
              value:
                kind === "word"
                  ? {
                      source: { topicCode: code },
                      profile: { meaningTr: "anlam" },
                      states: { writing: state },
                    }
                  : {
                      source: { topicCode: code },
                      objectiveCode: i === 0 ? "R19-O-001" : "R19-O-003",
                      stage: 0,
                    },
            })),
    }));
    const saved = await startStudySession({
      ...base,
      scope: { kind: "topic", topicCode: "R19-T-001" },
    });
    const run = saved.value as StudySession;
    expect(run.items.map((i) => i.kind)).toEqual(
      expect.arrayContaining(["word", "followup", "exercise"]),
    );
    expect(run.items.every((i) => i.topicCode === "R19-T-001")).toBe(true);
    expect(
      h.list.mock.calls.find((a) => a[0] === "word")![2].topicCodes,
    ).toEqual(["R19-T-001"]);
    expect(
      h.list.mock.calls.find((a) => a[0] === "followup")![2].objectiveCodes,
    ).toEqual(["R19-O-001"]);
  });
  it("does not hide the active session behind the last hundred closed sessions", async () => {
    await activeStudySession();
    expect(h.list).toHaveBeenCalledWith("session", expect.anything(), {
      limit: 1,
      status: "active",
    });
  });
  it("scopes transfer by its learning objective even when its supporting passage belongs to a different topic", async () => {
    h.list.mockImplementation(async (kind) => ({
      entries:
        kind !== "followup"
          ? []
          : [
              {
                key: "target-here",
                value: {
                  objectiveCode: "R19-O-001",
                  source: { topicCode: "R19-T-003" },
                  stage: 0,
                },
              },
              {
                key: "target-elsewhere",
                value: {
                  objectiveCode: "R19-O-003",
                  source: { topicCode: "R19-T-001" },
                  stage: 0,
                },
              },
            ],
    }));
    const saved = await startStudySession({
      ...base,
      scope: { kind: "topic", topicCode: "R19-T-001" },
    });
    const items = (saved.value as StudySession).items;
    expect(items).toContainEqual(
      expect.objectContaining({
        kind: "followup",
        targetKey: "target-here",
        topicCode: "R19-T-001",
      }),
    );
    expect(
      items.some(
        (i) => i.kind === "followup" && i.targetKey === "target-elsewhere",
      ),
    ).toBe(false);
  });
  it("allows explicit word study before its next due date and gives a useful empty result without committing", async () => {
    await expect(
      startStudySession({
        ...base,
        mode: "words",
        scope: { kind: "topic", topicCode: "R19-T-001" },
      }),
    ).rejects.toMatchObject({ code: "NO_STUDY_ITEMS" });
    const options = h.list.mock.calls.find((a) => a[0] === "word")![2];
    expect(options).toMatchObject({
      topicCodes: ["R19-T-001"],
      orderByDue: true,
    });
    expect(options).not.toHaveProperty("dueAt");
    expect(h.commit).not.toHaveBeenCalled();
  });
  it("resolves a shared goal within the chosen lesson instead of its first global association", async () => {
    const shared = structuredClone(catalog);
    shared.topics[2]!.objectives = structuredClone(
      shared.topics[0]!.objectives,
    );
    h.catalog.mockResolvedValue(shared);
    h.list.mockImplementation(async (kind) => ({
      entries:
        kind !== "followup"
          ? []
          : [
              {
                key: "shared-task",
                value: {
                  objectiveCode: "R19-O-001",
                  source: { topicCode: "R19-T-001" },
                  stage: 0,
                },
              },
            ],
    }));
    const saved = await startStudySession({
      ...base,
      scope: { kind: "topic", topicCode: "R19-T-003" },
    });
    const items = (saved.value as StudySession).items;
    expect(items.some((i) => i.kind === "followup")).toBe(true);
    expect(items.some((i) => i.kind === "exercise")).toBe(true);
    expect(items.every((i) => i.topicCode === "R19-T-003")).toBe(true);
  });
  it("reuses the same selection, rejects a changed request, and preserves legacy session readability", async () => {
    const first = await startStudySession({
      ...base,
      scope: { kind: "topic", topicCode: "R19-T-001" },
    });
    h.read.mockResolvedValue(first);
    expect(
      await startStudySession({
        ...base,
        scope: { kind: "topic", topicCode: "R19-T-001" },
      }),
    ).toEqual(first);
    await expect(
      startStudySession({
        ...base,
        scope: { kind: "topic", topicCode: "R19-T-002" },
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      startStudySession({
        ...base,
        count: 5,
        scope: { kind: "topic", topicCode: "R19-T-001" },
      }),
    ).rejects.toMatchObject({ status: 409 });
    const legacy = { ...(first.value as StudySession) };
    delete (legacy as Partial<StudySession>).scope;
    delete legacy.mode;
    delete legacy.requestedCount;
    expect(studySession.parse(legacy).scope).toEqual({ kind: "all" });
  });
});
