import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/validation/http";
const m = vi.hoisted(() => ({
  member: vi.fn(),
  admin: vi.fn(),
  rpc: vi.fn(),
  adminRpc: vi.fn(),
  check: vi.fn(),
  reference: vi.fn(),
  generate: vi.fn(),
  apply: vi.fn(),
  rate: vi.fn(),
  after: vi.fn(),
  jobs: [] as (() => void | Promise<void>)[],
  updates: [] as unknown[],
  saved: null as Record<string, unknown> | null,
  retryRow: null as unknown,
  retryEq: vi.fn(),
  adminEq: vi.fn(),
  claim: true,
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: m.after,
}));
vi.mock("@/lib/auth/member", () => ({ getMember: m.member }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: m.admin }));
vi.mock("@/lib/db/actions", () => ({
  rateLimit: m.rate,
  applyLearning: m.apply,
}));
vi.mock("@/lib/r19/practice", () => ({
  checkedR19Activity: m.check,
  r19FeedbackReference: m.reference,
}));
vi.mock("@/lib/ai/r19-feedback", () => ({ generateR19Feedback: m.generate }));
import { POST as closed } from "@/app/api/r19/practice/closed/route";
import {
  GET as openStatus,
  POST as open,
} from "@/app/api/r19/practice/open/route";

const edition = "45c52e21-1a5e-5055-b1e5-2d3035261c68",
  hash = "a".repeat(64),
  user = "11111111-1111-4111-8111-111111111111";
const base = {
  editionId: edition,
  exerciseCode: "R19-ACT-001",
  contentHash: hash,
  confidence: 3,
  requestId: "22222222-2222-4222-8222-222222222222",
};
const choice = { ...base, option: 2, responseMs: 1234 };
const written = { ...base, response: "Heute lerne ich Deutsch." };
const savedWritten = {
  response_text: written.response,
  material_content_sha256: hash,
  exercise: { code: base.exerciseCode },
};
const feedback = {
  summaryTr: "Zaman öbeğinden sonra çekimli fiil doğru yerde.",
  strengthsTr: [],
  suggestionsTr: [],
  correctedText: null,
  errors: [],
  retryRequired: false,
};
function request(
  body: unknown,
  origin = "https://app.test",
  signal?: AbortSignal,
) {
  return new Request("https://app.test/api/r19/practice/open", {
    method: "POST",
    headers: { host: "app.test", origin, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}
const status = (id = "7") =>
  openStatus(
    new Request(`https://app.test/api/r19/practice/open?attemptId=${id}`),
  );
function activity(kind = "open_feedback", measured = true) {
  return {
    item: {
      id: user,
      code: base.exerciseCode,
      kind,
      content_sha256: hash,
      prompt_markdown: "Zamanı başa alarak bir cümle yazabilirsin.",
      options: [{ option_order: 2, option_text: "Heute lerne ich Deutsch." }],
    },
    practice: {
      objective: {
        code: "R19-O-001",
        assessment: { closed_counts_toward_practice_state: measured },
      },
    },
  };
}
describe("R19 practice HTTP boundaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.updates = [];
    m.jobs = [];
    m.retryRow = null;
    m.claim = true;
    m.after.mockImplementation((job: () => void | Promise<void>) => {
      m.jobs.push(job);
    });
    m.saved = {
      id: 7,
      grading_status: "pending",
      grading_claimed_at: null,
      submitted_at: new Date().toISOString(),
      grading_feedback: null,
      state_applied_at: null,
      material_content_sha256: hash,
    };
    m.rpc.mockImplementation(async (name: string) => ({
      data:
        name === "r19_submit_open"
          ? 7
          : {
              attempt_id: 7,
              is_correct: true,
              explanation_tr:
                "Zaman öbeği bir bütündür; ardından çekimli fiil gelir.",
            },
      error: null,
    }));
    m.adminRpc.mockResolvedValue({
      data: { applied: true, duplicate: false, feedback },
      error: null,
    });
    const builder = {
      select: () => builder,
      eq: (key: string, value: unknown) => {
        m.adminEq(key, value);
        return builder;
      },
      in: () => builder,
      is: () => builder,
      update: (value: unknown) => {
        m.updates.push(value);
        return builder;
      },
      lt: async () => ({ data: null, error: null }),
      single: async () => ({ data: m.saved, error: null }),
      maybeSingle: async () => ({
        data: m.claim ? { id: 7 } : null,
        error: null,
      }),
      then: (resolve: (value: unknown) => unknown) =>
        resolve({ data: null, error: null }),
    };
    function memberAttempt() {
      let selection = "";
      const query = {
        select: (fields: string) => {
          selection = fields;
          return query;
        },
        eq: (key: string, value: unknown) => {
          m.retryEq(key, value);
          return query;
        },
        not: () => query,
        maybeSingle: async () => ({
          data: selection.startsWith("response_text") ? m.retryRow : m.saved,
          error: null,
        }),
      };
      return query;
    }
    m.member.mockResolvedValue({
      userId: user,
      db: {
        rpc: m.rpc,
        from: (table: string) =>
          table === "subscriptions"
            ? {
                select() {
                  return this;
                },
                eq() {
                  return this;
                },
                maybeSingle: async () => ({ data: null, error: null }),
              }
            : table === "exercise_attempts"
              ? memberAttempt()
              : {
                  select: async () => ({
                    data: [{ code: "VERB_POSITION" }],
                    error: null,
                  }),
                },
      },
    });
    m.admin.mockReturnValue({ rpc: m.adminRpc, from: () => builder });
    m.check.mockResolvedValue(activity());
    m.reference.mockResolvedValue({
      scope_tr: "Fiil ikinci ögededir.",
      passages: ["ilk sözcük veya sözcük grubunun hemen ardından"],
    });
    m.generate.mockResolvedValue({
      feedback,
      provider: "fixture",
      model: "synthetic",
    });
    m.apply.mockResolvedValue({});
  });
  it("checks origin, membership and source identity before capture", async () => {
    expect((await open(request(written, "https://attacker.test"))).status).toBe(
      403,
    );
    expect(m.member).not.toHaveBeenCalled();
    m.check.mockRejectedValue(new ApiError(409, "MATERIAL_CHANGED", "Yenile."));
    expect((await open(request(written))).status).toBe(409);
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.generate).not.toHaveBeenCalled();
  });
  it("uses the closed server key and the existing recognition engine", async () => {
    m.check.mockResolvedValue(activity("closed"));
    const response = await closed(request(choice));
    const result = await response.json();
    expect(response.status).toBe(200);
    expect(result).toMatchObject({
      saved: true,
      isCorrect: true,
      countsTowardPractice: true,
    });
    expect(m.rpc).toHaveBeenCalledWith(
      "r19_submit_closed",
      expect.objectContaining({
        p_edition_id: edition,
        p_content_sha256: hash,
        p_request_id: base.requestId,
        p_selected_option_order: 2,
      }),
    );
    expect(m.apply).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "recognition",
        performance: 1,
        provider: "deterministic",
        topicCode: "R19-O-001",
      }),
    );
    expect(m.generate).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty("score");
  });
  it("keeps communication-support choices out of measured state", async () => {
    m.check.mockResolvedValue(activity("closed", false));
    const result = await (await closed(request(choice))).json();
    expect(result.countsTowardPractice).toBe(false);
    expect(m.apply).not.toHaveBeenCalled();
    expect(m.adminRpc).toHaveBeenCalledWith(
      "r19_finish_feedback",
      expect.objectContaining({
        p_user_id: user,
        p_edition_id: edition,
        p_provider: "deterministic",
      }),
    );
  });
  it("acknowledges saved text before grading and serves only the committed feedback after disconnection", async () => {
    const browser = new AbortController();
    const response = await open(request(written, undefined, browser.signal));
    const result = await response.json();
    expect(response.status).toBe(202);
    expect(result).toMatchObject({
      saved: true,
      attemptId: 7,
      pending: true,
      feedback: null,
    });
    expect(m.generate).not.toHaveBeenCalled();
    expect(m.jobs).toHaveLength(1);
    const waiting = await status();
    expect(waiting.headers.get("cache-control")).toBe("private, no-store");
    expect(await waiting.json()).toMatchObject({
      pending: true,
      feedback: null,
    });
    expect(m.jobs).toHaveLength(1);
    browser.abort();
    await m.jobs[0]!();
    expect(m.rpc.mock.invocationCallOrder[0]).toBeLessThan(
      m.generate.mock.invocationCallOrder[0]!,
    );
    expect(m.generate).toHaveBeenCalledWith(
      expect.objectContaining({
        response: written.response,
        reference: expect.objectContaining({ passages: expect.any(Array) }),
      }),
      expect.any(AbortSignal),
    );
    const signal = m.generate.mock.calls[0]![1] as AbortSignal;
    expect(signal.aborted).toBe(false);
    expect(m.adminRpc).toHaveBeenCalledWith(
      "r19_finish_feedback",
      expect.objectContaining({
        p_attempt_id: 7,
        p_claim_token: expect.any(String),
      }),
    );
    m.saved = {
      ...m.saved,
      grading_status: "graded",
      grading_feedback: {
        ...feedback,
        summaryTr: "Stored winner",
        assessmentDimension: "formative_response",
      },
      state_applied_at: new Date().toISOString(),
    };
    const committed = await (await status()).json();
    expect(committed).toMatchObject({
      attemptId: 7,
      saved: true,
      pending: false,
      feedback: { ...feedback, summaryTr: "Stored winner" },
    });
    expect(m.apply).not.toHaveBeenCalled();
    expect(committed).not.toHaveProperty("score");
    expect(committed).not.toHaveProperty("provider");
    expect(committed.feedback).not.toHaveProperty("assessmentDimension");
  });
  it("replays stored feedback without another model call or claim", async () => {
    m.saved = {
      ...m.saved,
      grading_status: "graded",
      grading_feedback: {
        ...feedback,
        assessmentDimension: "formative_response",
      },
      state_applied_at: new Date().toISOString(),
    };
    const result = await (await open(request(written))).json();
    expect(result.feedback).toEqual(feedback);
    expect(m.generate).not.toHaveBeenCalled();
    expect(m.jobs).toHaveLength(0);
    expect(m.updates).toEqual([]);
  });
  it("resumes formative feedback from the stored text without submitting another attempt", async () => {
    m.retryRow = savedWritten;
    const response = await open(request({ retryAttemptId: 7 }));
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({
      saved: true,
      attemptId: 7,
      pending: true,
      feedback: null,
    });
    expect(m.retryEq).toHaveBeenCalledWith("id", 7);
    expect(m.retryEq).toHaveBeenCalledWith("user_id", user);
    expect(m.retryEq).toHaveBeenCalledWith("material_edition_id", edition);
    expect(m.retryEq).toHaveBeenCalledWith(
      "exercise.material_activity_kind",
      "open_feedback",
    );
    expect(m.generate).not.toHaveBeenCalled();
    await m.jobs[0]!();
    expect(m.generate).toHaveBeenCalledWith(
      expect.objectContaining({ response: written.response }),
      expect.any(AbortSignal),
    );
    expect(m.adminRpc).toHaveBeenCalledWith(
      "r19_finish_feedback",
      expect.objectContaining({ p_attempt_id: 7 }),
    );
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("rejects an inaccessible or modified retry before a model call or privileged write", async () => {
    expect((await open(request({ retryAttemptId: 7 }))).status).toBe(404);
    m.retryRow = savedWritten;
    expect(
      (await open(request({ retryAttemptId: 7, response: "Andere Antwort." })))
        .status,
    ).toBe(400);
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.admin).not.toHaveBeenCalled();
    expect(m.generate).not.toHaveBeenCalled();
  });
  it("keeps a provider failure as a saved, pending response and releases only its lease", async () => {
    m.generate.mockRejectedValue(
      new ApiError(
        503,
        "FEEDBACK_UNAVAILABLE",
        "Yanıtın kaydedildi. Yeniden deneyebilirsin.",
      ),
    );
    const response = await open(request(written));
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({
      saved: true,
      attemptId: 7,
      pending: true,
      feedback: null,
    });
    await m.jobs[0]!();
    expect(m.updates.at(-1)).toEqual({ grading_status: "failed" });
    expect(m.adminEq).toHaveBeenCalledWith(
      "grading_claim_token",
      (m.updates[0] as { grading_claim_token: string }).grading_claim_token,
    );
    m.saved = { ...m.saved, grading_status: "failed" };
    expect(await (await status()).json()).toMatchObject({
      pending: true,
      feedback: null,
      retryable: true,
    });
    expect(m.apply).not.toHaveBeenCalled();
    expect(m.adminRpc).not.toHaveBeenCalled();
  });
  it("does not publish model feedback if the source-bound commit fails", async () => {
    m.adminRpc.mockResolvedValue({ data: null, error: { code: "55000" } });
    const response = await open(request(written));
    expect(response.status).toBe(202);
    await m.jobs[0]!();
    m.saved = { ...m.saved, grading_status: "failed" };
    expect(await (await status()).json()).toMatchObject({
      pending: true,
      feedback: null,
      retryable: true,
    });
    expect(m.updates.at(-1)).toEqual({ grading_status: "failed" });
  });
  it("does not generate a second answer while another claim is active", async () => {
    m.saved = {
      ...m.saved,
      grading_status: "grading",
      grading_claimed_at: new Date().toISOString(),
    };
    const response = await open(request(written));
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({
      pending: true,
      feedback: null,
      retryable: false,
    });
    expect(m.jobs).toHaveLength(0);
    expect(m.updates).toHaveLength(0);
  });
  it("does not schedule work if a concurrent request wins the claim", async () => {
    m.claim = false;
    const response = await open(request(written));
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({
      pending: true,
      feedback: null,
    });
    expect(m.generate).not.toHaveBeenCalled();
    expect(m.jobs).toHaveLength(0);
  });
  it("makes a lost grading job recoverable without writing from the status endpoint", async () => {
    m.saved = {
      ...m.saved,
      grading_status: "grading",
      grading_claimed_at: new Date(Date.now() - 121_000).toISOString(),
    };
    expect(await (await status()).json()).toMatchObject({
      pending: true,
      feedback: null,
      retryable: true,
    });
    expect(m.admin).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.jobs).toHaveLength(0);
  });
  it("keeps status private and denies malformed attempt identifiers", async () => {
    expect((await status("7x")).status).toBe(400);
    m.saved = null;
    expect((await status()).status).toBe(404);
    expect(m.retryEq).toHaveBeenCalledWith("user_id", user);
    m.member.mockRejectedValue(
      new ApiError(401, "UNAUTHORIZED", "Giriş gerekli."),
    );
    expect((await status()).status).toBe(401);
    expect(m.admin).not.toHaveBeenCalled();
    expect(m.jobs).toHaveLength(0);
  });
  it("reports a saved answer as retryable if scheduling fails", async () => {
    m.after.mockImplementationOnce(() => {
      throw new Error("Unscheduled");
    });
    const response = await open(request(written));
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({
      saved: true,
      attemptId: 7,
      pending: true,
      retryable: true,
    });
    expect(m.updates.at(-1)).toEqual({ grading_status: "failed" });
    expect(m.generate).not.toHaveBeenCalled();
  });

  it("saves a free written exercise but refuses paid AI feedback and retries", async () => {
    vi.stubEnv("PREMIUM_ENFORCED", "true");
    try {
      const response = await open(request(written));
      expect(response.status).toBe(402);
      expect(await response.json()).toMatchObject({
        saved: true,
        attemptId: 7,
        code: "PREMIUM_REQUIRED",
      });
      m.retryRow = savedWritten;
      expect((await open(request({ retryAttemptId: 7 }))).status).toBe(402);
      expect(m.rpc).toHaveBeenCalledTimes(1);
      expect(m.after).not.toHaveBeenCalled();
      expect(m.admin).not.toHaveBeenCalled();
      expect(m.generate).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
