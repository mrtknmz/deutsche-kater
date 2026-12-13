import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import type { PersonalRecord } from "@/lib/r19/personal-learning-types";
import type { LearningChange } from "@/lib/r19/personal-learning-store";

const m = vi.hoisted(() => ({
  read: vi.fn(),
  list: vi.fn(),
  commit: vi.fn(),
  generate: vi.fn(),
  answer: vi.fn(),
  activity: vi.fn(),
  reference: vi.fn(),
  member: vi.fn(),
  catalog: vi.fn(),
  topic: vi.fn(),
}));
vi.mock("@/lib/r19/personal-learning-store", () => ({
  readLearningRecord: m.read,
  listLearningRecords: m.list,
  createLearningCommitter: async () => m.commit,
  commitLearning: m.commit,
}));
vi.mock("@/lib/r19/personal-learning-ai", () => ({
  personalLearningTool: m.generate,
}));
vi.mock("@/lib/r19/attempts", () => ({ getAnswerDetail: m.answer }));
vi.mock("@/lib/auth/member", () => ({ getMember: m.member }));
vi.mock("@/lib/r19/practice", () => ({
  checkedR19Activity: m.activity,
  r19FeedbackReference: m.reference,
}));
vi.mock("@/lib/r19/source", () => ({
  R19_EDITION_ID: "edition",
  materialResult: (r: { data: unknown }, s: z.ZodType) => s.parse(r.data),
  readR19Catalog: m.catalog,
  readR19Topic: m.topic,
  getR19Topic: m.topic,
}));
vi.mock("@/lib/r19/word-learning", () => ({ learningSignature: vi.fn() }));
import {
  getFollowupPreparation,
  prepareFollowup,
} from "@/lib/r19/targeted-learning";
import { ApiError } from "@/lib/validation/http";

const original = {
  exercise: { code: "R19-O-016__OPEN_V1" },
  material_content_sha256: "f".repeat(64),
  response_text: "Deshalb ich bleibe zu Hause.",
  is_correct: null,
  grading_feedback: null,
};
const hash = "a".repeat(64);
const node = { source_id: "r19-t005-n003", source_sha256: hash };
const rows = new Map<string, PersonalRecord<unknown>>();
const read = (kind: PersonalRecord<unknown>["kind"], key: string) =>
  rows.get(kind + ":" + key) ?? {
    kind,
    key,
    revision: 0,
    value: null,
    updatedAt: "",
  };
const lease = () =>
  read("workspace", "followup-prepare:17").value as {
    state: string;
    taskKey: string;
    expiresAt: string;
  };
const followups = () => [...rows.values()].filter((r) => r.kind === "followup");
const jobs: (() => Promise<void>)[] = [];
const schedule = (job: () => Promise<void>) => void jobs.push(job);
const t0 = new Date("2026-11-09T08:00:00Z");

describe("one recoverable follow-up per original answer", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(t0);
    rows.clear();
    jobs.length = 0;
    m.read.mockImplementation(async (kind, key) => read(kind, key));
    m.list.mockImplementation(async (kind, _schema, options) => ({
      entries: [...rows.values()].filter(
        (r) =>
          r.kind === kind &&
          (r.value as { originAttemptId?: number })?.originAttemptId ===
            options.originAttemptId,
      ),
    }));
    m.commit.mockImplementation(async (changes: LearningChange[]) => {
      if (
        changes.some((c) => read(c.kind, c.key).revision !== c.expectedRevision)
      )
        throw new ApiError(
          409,
          "PERSONAL_RECORD_CHANGED",
          "Başka sekmede güncellendi.",
        );
      return changes.map((c) => {
        const row = {
          kind: c.kind,
          key: c.key,
          value: c.value,
          revision: c.expectedRevision + 1,
          updatedAt: new Date().toISOString(),
        };
        rows.set(c.kind + ":" + c.key, row);
        return row;
      });
    });
    m.answer.mockResolvedValue(original);
    m.activity.mockResolvedValue({
      item: { prompt_markdown: "Asıl soru", options: [] },
      practice: { objective: { code: "R19-O-016" } },
      references: [{ node_id: "fixture" }],
    });
    m.member.mockResolvedValue({
      db: {
        from: () => ({
          select: () => ({
            eq: () => ({ in: async () => ({ data: [node], error: null }) }),
          }),
        }),
      },
    });
    m.reference.mockResolvedValue({
      passages: ["Deshalb ana cümlenin bir ögesidir."],
    });
    m.catalog.mockResolvedValue({ topics: [{ code: "R19-T-005" }] });
    m.topic.mockResolvedValue({
      nodes: [
        {
          id: node.source_id,
          source_sha256: hash,
          tree: { value: "Deshalb ana cümlenin bir ögesidir." },
        },
      ],
    });
    m.generate.mockResolvedValue({
      explanationTr: "Deshalb cümlenin ilk ögesi olabilir.",
      questions: [
        "Hava kötü, evde kaldığını nasıl söylersin?",
        "Tren gecikti, sonucu nasıl anlatırsın?",
      ],
    });
  });
  afterEach(() => vi.useRealTimers());

  it("joins two simultaneous requests and publishes a single completed task after acknowledgement", async () => {
    const all = await Promise.all([
      prepareFollowup(17, "tab-a", schedule),
      prepareFollowup(17, "tab-b", schedule),
    ]);
    expect(all.map((x) => x.preparation)).toEqual(["preparing", "preparing"]);
    expect(jobs).toHaveLength(1);
    expect(m.generate).not.toHaveBeenCalled();
    expect((await getFollowupPreparation(17)).preparation).toBe("preparing");
    expect(followups()).toHaveLength(0);
    const taskKey = lease().taskKey;
    await jobs[0]!();
    expect(m.generate).toHaveBeenCalledTimes(1);
    expect(followups().map((x) => x.key)).toEqual([taskKey]);
    expect((await prepareFollowup(17, "tab-c", schedule)).task?.key).toBe(
      taskKey,
    );
    expect(jobs).toHaveLength(1);
  });
  it("uses the terminal reservation if the list read missed an atomic completion", async () => {
    await prepareFollowup(17, "tab-a", schedule);
    await jobs[0]!();
    m.list.mockResolvedValueOnce({ entries: [] });
    const outcome = await prepareFollowup(17, "tab-b", schedule);
    expect(outcome.preparation).toBe("ready");
    expect(outcome.task?.key).toBe(lease().taskKey);
    expect(jobs).toHaveLength(1);
  });
  it("keeps the same identity after a failed job or an expired preparation", async () => {
    await prepareFollowup(17, "tab-a", schedule);
    const taskKey = lease().taskKey;
    m.generate.mockRejectedValueOnce(
      new ApiError(503, "LEARNING_HELP_UNAVAILABLE", "Bekle."),
    );
    await jobs[0]!();
    expect((await getFollowupPreparation(17)).preparation).toBe("retryable");
    expect(followups()).toHaveLength(0);
    await prepareFollowup(17, "tab-b", schedule);
    expect(lease().taskKey).toBe(taskKey);
    vi.setSystemTime(new Date(Date.parse(lease().expiresAt) + 5));
    expect((await getFollowupPreparation(17)).preparation).toBe("retryable");
    await prepareFollowup(17, "tab-c", schedule);
    await jobs[1]!();
    expect(followups()).toHaveLength(0);
    expect(lease().state).toBe("preparing");
    await jobs[2]!();
    expect(followups().map((x) => x.key)).toEqual([taskKey]);
  });
  it("does not reserve work for a foreign or missing answer", async () => {
    m.answer.mockResolvedValue(null);
    await expect(prepareFollowup(17, "other", schedule)).rejects.toMatchObject({
      code: "ANSWER_NOT_FOUND",
    });
    expect(m.commit).not.toHaveBeenCalled();
    expect(jobs).toHaveLength(0);
  });
  it("opens old saved work for the same answer without changing its identity", async () => {
    rows.set("followup:legacy", {
      kind: "followup",
      key: "legacy",
      revision: 5,
      updatedAt: t0.toISOString(),
      value: { originAttemptId: 17 },
    });
    expect((await prepareFollowup(17, "new-key", schedule)).task?.key).toBe(
      "legacy",
    );
    await expect(prepareFollowup(18, "legacy", schedule)).rejects.toMatchObject(
      { code: "REQUEST_CHANGED" },
    );
    expect(jobs).toHaveLength(0);
    expect(m.commit).not.toHaveBeenCalled();
  });
  it("allows explicit retry if the scheduler could not accept the job", async () => {
    const outcome = await prepareFollowup(17, "tab-a", () => {
      throw Error("schedule unavailable");
    });
    expect(outcome.preparation).toBe("retryable");
    expect(lease().state).toBe("retryable");
    expect(m.generate).not.toHaveBeenCalled();
    expect(followups()).toHaveLength(0);
  });
});
