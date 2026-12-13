import { beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  createAdmin: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: harness.createAdmin,
}));

import { GET } from "@/app/api/cron/supabase-activity/route";
import release from "@/content/r19/release.json";

function queryClient(errors: Array<{ message: string } | null> = []) {
  const edition = {
    id: release.edition_id,
    curriculum_id: release.curriculum_id,
    is_active: true,
    corpus_sha256: release.source_lock.corpus_sha256,
    objectives_sha256: release.objectives_sha256,
  };
  const counts: Record<string, number> = {
    material_topics: release.counts.topics,
    material_nodes: release.counts.all_nodes,
    learning_objectives: release.counts.objectives,
  };
  const from = vi.fn((table: string) => {
    const error = errors[from.mock.calls.length - 1] ?? null;
    const builder = {
      select: vi.fn(() => builder),
      eq: vi.fn(() => builder),
      maybeSingle: vi.fn(async () => ({ data: edition, error })),
      then: (resolve: (value: unknown) => unknown) =>
        Promise.resolve({ count: counts[table], error }).then(resolve),
    };
    return builder;
  });
  return { client: { from }, edition, counts };
}

describe("Supabase activity cron route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-cron-secret";
  });

  it("rejects missing or incorrect Vercel cron authorization before querying Supabase", async () => {
    const { client } = queryClient();
    harness.createAdmin.mockReturnValue(client);

    const missing = await GET(
      new Request("https://app.test/api/cron/supabase-activity"),
    );
    const incorrect = await GET(
      new Request("https://app.test/api/cron/supabase-activity", {
        headers: { authorization: "Bearer wrong-secret" },
      }),
    );

    expect(missing.status).toBe(401);
    expect(incorrect.status).toBe(401);
    expect(client.from).not.toHaveBeenCalled();
  });

  it("checks the active release hashes and source completeness with read-only queries", async () => {
    const { client } = queryClient();
    harness.createAdmin.mockReturnValue(client);

    const response = await GET(
      new Request("https://app.test/api/cron/supabase-activity", {
        headers: { authorization: "Bearer test-cron-secret" },
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      ok: true,
      edition: "R19",
    });
    expect(client.from.mock.calls.map(([table]) => table)).toEqual([
      "material_editions",
      "material_topics",
      "material_nodes",
      "learning_objectives",
    ]);
  });
  it.each(["inactive", "wrong_hash", "missing_nodes", "missing_goals"])(
    "does not report a healthy R19 release for %s",
    async (problem) => {
      const { client, edition, counts } = queryClient();
      if (problem === "inactive") edition.is_active = false;
      if (problem === "wrong_hash") edition.corpus_sha256 = "0".repeat(64);
      if (problem === "missing_nodes")
        counts.material_nodes = release.counts.all_nodes - 1;
      if (problem === "missing_goals") counts.learning_objectives = 0;
      harness.createAdmin.mockReturnValue(client);
      const response = await GET(
        new Request("https://app.test/api/cron/supabase-activity", {
          headers: { authorization: "Bearer test-cron-secret" },
        }),
      );
      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({
        error: "material_unavailable",
      });
    },
  );

  it("returns a generic failure when a database request fails", async () => {
    const { client } = queryClient([{ message: "private database detail" }]);
    harness.createAdmin.mockReturnValue(client);

    const response = await GET(
      new Request("https://app.test/api/cron/supabase-activity", {
        headers: { authorization: "Bearer test-cron-secret" },
      }),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "database_unavailable",
    });
  });

  it("fails closed when no cron secret is configured", async () => {
    delete process.env.CRON_SECRET;
    const { client } = queryClient();
    harness.createAdmin.mockReturnValue(client);

    const response = await GET(
      new Request("https://app.test/api/cron/supabase-activity", {
        headers: { authorization: "Bearer test-cron-secret" },
      }),
    );

    expect(response.status).toBe(401);
    expect(client.from).not.toHaveBeenCalled();
  });
});
