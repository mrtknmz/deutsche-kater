import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({
  member: vi.fn(),
  rows: vi.fn(),
  write: vi.fn(),
  rate: vi.fn(),
  tool: vi.fn(),
}));
vi.mock("@/lib/auth/member", () => ({ getMember: h.member }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => ({ upsert: h.write }) }),
}));
vi.mock("@/lib/db/actions", () => ({ rateLimit: h.rate }));
vi.mock("@/lib/ai/gemini-live", () => ({
  requestGeminiLiveTool: h.tool,
  GeminiLiveError: class extends Error {
    constructor(public code: string) {
      super(code);
    }
  },
}));
import { prepareVocabularyCard } from "@/lib/wortliste/cards";
import { vocabularyEntries, vocabularyHash } from "@/lib/wortliste/source";
import { GeminiLiveError } from "@/lib/ai/gemini-live";
const entry = vocabularyEntries.find((e) => e.lemma === "Buch")!;
const profile = {
  meaningTr: "kitap",
  exampleDe: "Das Buch liegt neben meinem Heft.",
  exampleTr: "Kitap defterimin yanında duruyor.",
  usageTr: "Buch tek bir kitabı, Bücher birden fazla kitabı anlatır.",
  noun: {
    article: "das",
    plural: "die Bücher",
    number: "regular",
    noteTr: null,
  },
  verb: null,
};
beforeEach(() => {
  vi.resetAllMocks();
  const chain = { select: () => chain, eq: () => chain, maybeSingle: h.rows };
  h.member.mockResolvedValue({ db: { from: () => chain } });
  h.rows.mockResolvedValue({ data: null, error: null });
  h.write.mockResolvedValue({ error: null });
  h.rate.mockResolvedValue(undefined);
});
describe("Wortliste private cache and bounded Live preparation", () => {
  it("publishes the checked result and never writes a learner score or history", async () => {
    const reviewed = {
      ...profile,
      usageTr:
        "Buch tekil, Bücher çoğul biçimidir. İsimle birlikte das artikeli kullanılır.",
    };
    h.rows
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { explanation: reviewed }, error: null });
    h.tool.mockResolvedValueOnce(profile).mockResolvedValueOnce(reviewed);
    const result = await prepareVocabularyCard(entry.id, vocabularyHash);
    expect(h.tool).toHaveBeenCalledTimes(2);
    expect(h.tool.mock.calls.map((c) => c[0].tool.name)).toEqual([
      "wortliste_card",
      "wortliste_card_polish",
    ]);
    expect(h.write.mock.calls[0]![0]).toMatchObject({
      corpus_hash: vocabularyHash,
      entry_id: entry.id,
      model: "gemini-3.8-live",
      explanation: reviewed,
    });
    expect(h.write.mock.calls[0]![0]).not.toHaveProperty("user_id");
    expect(result.explanation).toEqual(reviewed);
  });
  it("serves a valid cached card without another model call or rate-limit charge", async () => {
    h.rows.mockResolvedValue({ data: { explanation: profile }, error: null });
    expect((await prepareVocabularyCard(entry.id, vocabularyHash)).id).toBe(
      entry.id,
    );
    expect(h.tool).not.toHaveBeenCalled();
    expect(h.rate).not.toHaveBeenCalled();
    expect(h.write).not.toHaveBeenCalled();
  });
  it("rejects stale source hashes and unknown entries before provider access", async () => {
    await expect(
      prepareVocabularyCard(entry.id, "0".repeat(64)),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      prepareVocabularyCard("g-" + "0".repeat(20), vocabularyHash),
    ).rejects.toMatchObject({ status: 404 });
    expect(h.tool).not.toHaveBeenCalled();
    expect(h.write).not.toHaveBeenCalled();
  });
  it("does not publish an unchecked draft if the checking call fails", async () => {
    h.tool
      .mockResolvedValueOnce(profile)
      .mockRejectedValueOnce(new GeminiLiveError("LIVE_PROTOCOL"));
    await expect(
      prepareVocabularyCard(entry.id, vocabularyHash),
    ).rejects.toMatchObject({ status: 503 });
    expect(h.tool).toHaveBeenCalledTimes(2);
    expect(h.write).not.toHaveBeenCalled();
  });
  it("retries a transient failure at most once and never switches provider", async () => {
    h.tool.mockRejectedValue(new GeminiLiveError("LIVE_RESULT_INVALID"));
    await expect(
      prepareVocabularyCard(entry.id, vocabularyHash),
    ).rejects.toMatchObject({ status: 503 });
    expect(h.tool).toHaveBeenCalledTimes(2);
    expect(h.write).not.toHaveBeenCalled();
  });
});
