import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  member: vi.fn(),
  admin: vi.fn(),
  rpc: vi.fn(),
  cached: null as unknown,
  generate: vi.fn(),
  context: vi.fn(),
  limit: vi.fn(),
}));
vi.mock("@/lib/auth/member", () => ({ getMember: mocks.member }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.admin }));
vi.mock("@/lib/db/actions", () => ({ rateLimit: mocks.limit }));
vi.mock("@/lib/ai/gemini-live", async (original) => ({
  ...(await original<typeof import("@/lib/ai/gemini-live")>()),
  requestGeminiLiveTool: mocks.generate,
}));
vi.mock("@/lib/ai/r19-context", () => ({
  r19TutorContext: mocks.context,
  R19_TUTOR_SYSTEM: "Natural teaching, grammar before examples.",
}));
vi.mock("@/lib/r19/source", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/r19/source")>();
  return {
    ...original,
    getR19Catalog: async () => ({
      topics: [{ code: "R19-T-001", title: "Ana cümle" }],
    }),
  };
});
import { POST } from "@/app/api/tutor/route";
import { GeminiLiveError } from "@/lib/ai/gemini-live";

const edition = "45c52e21-1a5e-5055-b1e5-2d3035261c68";
const thread = "22222222-2222-4222-8222-222222222222";
const refs = [{ topic_code: "R19-T-001", node_id: "r19-t001-n001" }];
const input = {
  editionId: edition,
  mode: "chat",
  message: "Fiilin yerini açıklar mısın?",
  requestId: "11111111-1111-4111-8111-111111111111",
};
function request(body: unknown, origin = "https://app.test") {
  return new Request("https://app.test/api/tutor", {
    method: "POST",
    headers: { host: "app.test", origin, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
async function events(response: Response) {
  return (await response.text())
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}
describe("R19 tutor HTTP integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cached = null;
    mocks.member.mockResolvedValue({ userId: "member-auth-id" });
    mocks.limit.mockResolvedValue(undefined);
    mocks.context.mockResolvedValue({
      sourceRefs: refs,
      tail: { thread: null, messages: [] },
      context: {
        edition_id: edition,
        source_passages: [{ markdown: "Çekimli fiil ikinci konumdadır." }],
      },
    });
    mocks.generate.mockResolvedValue({
      answer: "Generated answer",
      sourceNodeIds: [refs[0]!.node_id],
    });
    mocks.rpc.mockImplementation(async (name: string) => ({
      error: null,
      data:
        name === "r19_begin_tutor_turn"
          ? thread
          : {
              text: "Stored winning answer",
              message_json: { edition_id: edition, source_refs: refs },
            },
    }));
    const select = {
      select: () => select,
      eq: () => select,
      maybeSingle: async () => ({ data: mocks.cached, error: null }),
    };
    mocks.admin.mockReturnValue({ rpc: mocks.rpc, from: () => select });
  });
  it("repairs transient invalid output within three attempts and commits only once", async () => {
    mocks.generate
      .mockRejectedValueOnce(new GeminiLiveError("LIVE_RESULT_INVALID"))
      .mockRejectedValueOnce(new GeminiLiveError("LIVE_TIMEOUT"));
    const output = await events(await POST(request(input)));
    expect(output.at(-1).type).toBe("done");
    expect(output.filter((event) => event.type === "status")).toHaveLength(2);
    expect(mocks.generate).toHaveBeenCalledTimes(3);
    expect(mocks.generate.mock.calls[1]![0].realtimeText).toBe(false);
    expect(mocks.generate.mock.calls[1]![0].system).toContain(
      "allowedSourceNodeIds",
    );
    expect(
      mocks.rpc.mock.calls.filter(
        (call) => call[0] === "r19_finish_tutor_turn",
      ),
    ).toHaveLength(1);
  });
  it("reopens a failed Live protocol session within the same saved tutor turn", async () => {
    mocks.generate.mockRejectedValueOnce(new GeminiLiveError("LIVE_PROTOCOL"));
    const out = await events(await POST(request(input)));
    expect(out.at(-1).type).toBe("done");
    expect(out.filter((ev) => ev.type === "status")).toHaveLength(1);
    expect(mocks.generate.mock.calls.map(([o]) => o.realtimeText)).toEqual([
      true,
      false,
    ]);
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual([
      "r19_begin_tutor_turn",
      "r19_finish_tutor_turn",
    ]);
  });
  it("requires the current edition and origin before retrieving or generating content", async () => {
    expect(
      (await POST(request({ ...input, editionId: undefined }))).status,
    ).toBe(409);
    expect((await POST(request(input, "https://attacker.test"))).status).toBe(
      403,
    );
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("sends actual R19 context and emits the committed answer with live lesson links", async () => {
    const response = await POST(request(input));
    const output = await events(response);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(mocks.generate.mock.calls[0]![0].system).toContain(
      "Çekimli fiil ikinci konumdadır.",
    );
    expect(mocks.generate.mock.calls[0]![0].tool.terminal).toBe(true);
    expect(mocks.rpc).toHaveBeenCalledWith(
      "r19_begin_tutor_turn",
      expect.objectContaining({
        p_user_id: "member-auth-id",
        p_edition_id: edition,
        p_source_refs: refs,
      }),
    );
    expect(mocks.rpc).toHaveBeenCalledWith(
      "r19_finish_tutor_turn",
      expect.objectContaining({
        p_thread_id: thread,
        p_message: "Generated answer",
        p_source_refs: refs,
        p_provider: "gemini-live",
        p_model: "gemini-3.8-live",
      }),
    );
    expect(output.find((e) => e.type === "text").text).toBe(
      "Stored winning answer",
    );
    expect(output.find((e) => e.type === "sources").sources[0].href).toBe(
      "/learn/R19-T-001#r19-t001-n001",
    );
    expect(output.at(-1).type).toBe("done");
  });
  it("validates teacher prose before accepting a new sourced response", async () => {
    await events(await POST(request(input)));
    const accept = mocks.generate.mock.calls[0]![0].accept;
    expect(
      accept({
        answer: "jede Nacht demelisin.",
        sourceNodeIds: [refs[0]!.node_id],
      }),
    ).toBe(false);
    expect(
      accept({
        answer: "Bu kullanımda jede Nacht denir.",
        sourceNodeIds: [refs[0]!.node_id],
      }),
    ).toBe(true);
  });
  it("replays a current source-bound answer without a second model call", async () => {
    mocks.cached = {
      message_text: "Saved answer",
      message_json: { edition_id: edition, source_refs: refs },
    };
    const output = await events(await POST(request(input)));
    expect(output.find((e) => e.type === "text").text).toBe("Saved answer");
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
  it("does not store or display an incomplete Live turn", async () => {
    mocks.generate.mockRejectedValue(new Error("Incomplete Live turn"));
    const output = await events(await POST(request(input)));
    expect(
      output.some((event) => event.type === "text" || event.type === "done"),
    ).toBe(false);
    expect(output.at(-1).type).toBe("error");
    expect(mocks.rpc).not.toHaveBeenCalledWith(
      "r19_finish_tutor_turn",
      expect.anything(),
    );
  });
  it("does not display an uncommitted model answer when storage fails", async () => {
    mocks.rpc.mockImplementation(async (name: string) =>
      name === "r19_begin_tutor_turn"
        ? { error: null, data: thread }
        : { error: { code: "55000" }, data: null },
    );
    const output = await events(await POST(request(input)));
    expect(output.some((e) => e.type === "text")).toBe(false);
    expect(output.at(-1).type).toBe("error");
  });

  it("rejects an exhausted tutor trial before starting a turn or provider call", async () => {
    vi.stubEnv("PREMIUM_ENFORCED", "true");
    try {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: null, error: null }),
      };
      mocks.member.mockResolvedValue({
        userId: "owner",
        db: { from: () => query },
      });
      mocks.rpc.mockResolvedValue({ data: false, error: null });
      const response = await POST(request(input));
      expect(response.status).toBe(402);
      expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith(
        "reserve_tutor_question",
        {
          p_user_id: "owner",
          p_request_id: input.requestId,
          p_question_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
        },
      );
      expect(mocks.context).not.toHaveBeenCalled();
      expect(mocks.generate).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
