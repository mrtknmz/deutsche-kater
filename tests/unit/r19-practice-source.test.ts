import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  member: vi.fn(),
  practice: vi.fn(),
  nodes: [] as unknown[],
  goal: {
    scope_tr: "Fiilin ikinci konumu",
    success_criterion_tr: "Özne veya zaman öbeğinden sonra fiili kurar.",
  },
}));
vi.mock("@/lib/auth/member", () => ({ getMember: m.member }));
vi.mock("@/lib/r19/source", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/r19/source")>()),
  getR19Practice: m.practice,
}));
import { checkedR19Activity, r19FeedbackReference } from "@/lib/r19/practice";
const id = "11111111-1111-4111-8111-111111111111";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
describe("R19 practice source integrity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.nodes = [
      {
        id,
        source_id: "r19-t001-n001",
        markdown: "Çekimli fiil ilk ögeden sonra gelir.",
        source_sha256: sha("Çekimli fiil ilk ögeden sonra gelir."),
      },
    ];
    m.member.mockResolvedValue({
      db: {
        from: (table: string) => {
          const query = {
            select: () => query,
            eq: () => query,
            in: async () => ({ error: null, data: m.nodes }),
            single: async () => ({ error: null, data: m.goal }),
          };
          return table === "material_nodes" || table === "learning_objectives"
            ? query
            : {};
        },
      },
    });
  });
  it("rejects a retired edition before querying any exercise or capturing a response", async () => {
    await expect(
      checkedR19Activity(
        "22222222-2222-4222-8222-222222222222",
        "OLD",
        sha("old"),
      ),
    ).rejects.toMatchObject({ status: 409, code: "MATERIAL_CHANGED" });
    expect(m.member).not.toHaveBeenCalled();
    expect(m.practice).not.toHaveBeenCalled();
  });
  it("keeps the complete source passage and the authored success criterion", async () => {
    const { db } = await m.member();
    const activity = {
      references: [
        {
          node_id: id,
          source_sha256: sha("Çekimli fiil ilk ögeden sonra gelir."),
          quote: "ilk ögeden sonra",
        },
      ],
      practice: {
        objective: {
          id,
          outcome: "Cümle kurar.",
          assessment: { profile_id: "FORM_MEANING" },
        },
      },
    };
    const result = await r19FeedbackReference(
      activity as unknown as Awaited<ReturnType<typeof checkedR19Activity>>,
      db,
    );
    expect(result.passages).toEqual(["Çekimli fiil ilk ögeden sonra gelir."]);
    expect(result.success_criterion_tr).toBe(m.goal.success_criterion_tr);
  });
  it("rejects a changed node or an unsupported quote instead of silently grading against it", async () => {
    const { db } = await m.member();
    const activity = {
      references: [
        {
          node_id: id,
          source_sha256: sha("Çekimli fiil ilk ögeden sonra gelir."),
          quote: "kaynakta bulunmuyor",
        },
      ],
      practice: { objective: { id } },
    };
    await expect(
      r19FeedbackReference(
        activity as unknown as Awaited<ReturnType<typeof checkedR19Activity>>,
        db,
      ),
    ).rejects.toMatchObject({ code: "MATERIAL_INTEGRITY" });
    activity.references[0]!.quote = "ilk ögeden sonra";
    m.nodes = [
      {
        id,
        source_id: "r19-t001-n001",
        markdown: "Değişmiş metin",
        source_sha256: activity.references[0]!.source_sha256,
      },
    ];
    await expect(
      r19FeedbackReference(
        activity as unknown as Awaited<ReturnType<typeof checkedR19Activity>>,
        db,
      ),
    ).rejects.toMatchObject({ code: "MATERIAL_INTEGRITY" });
  });
});
