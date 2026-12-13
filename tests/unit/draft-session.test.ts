import { afterEach, describe, expect, it, vi } from "vitest";
import {
  beginDraftSession,
  endDraftSession,
  writeLocalDraft,
  draftKey,
  clearLocalDrafts,
  deviceStudyEpoch,
  rememberPracticeSubmission,
  acknowledgePracticeSubmission,
} from "@/lib/local-drafts";
afterEach(() => {
  beginDraftSession();
  vi.unstubAllGlobals();
});

describe("unacknowledged practice submissions", () => {
  function storage() {
    const saved = new Map<string, string>();
    const local = {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
      removeItem: (key: string) => saved.delete(key),
    };
    vi.stubGlobal(
      "localStorage",
      new Proxy(local, {
        ownKeys: () => [...saved.keys()],
        getOwnPropertyDescriptor: () => ({
          enumerable: true,
          configurable: true,
        }),
      }),
    );
    vi.stubGlobal("window", new EventTarget());
    beginDraftSession();
    clearLocalDrafts();
    return saved;
  }

  it("preserves the first response time and retry parent without storing the answer", async () => {
    const saved = storage();
    const epoch = deviceStudyEpoch(),
      scope = "a".repeat(24);
    const signature = JSON.stringify({
      option: 2,
      answer: "Heute lerne ich Deutsch.",
      confidence: 2,
    });
    const first = await rememberPracticeSubmission(
      scope,
      "exercise:hash",
      signature,
      epoch,
      { responseMs: 1234, retryOf: 7 },
    );
    const retried = await rememberPracticeSubmission(
      scope,
      "exercise:hash",
      signature,
      epoch,
      { responseMs: 99000, retryOf: null },
    );
    expect(retried).toEqual(first);
    expect(first).toMatchObject({ responseMs: 1234, retryOf: 7 });
    expect([...saved].flat().join(" ")).not.toContain("Heute");
    expect([...saved].flat().join(" ")).not.toContain(signature);
    acknowledgePracticeSubmission(first!, epoch);
    const next = await rememberPracticeSubmission(
      scope,
      "exercise:hash",
      signature,
      epoch,
      { responseMs: 99, retryOf: null },
    );
    expect(next!.requestId).not.toBe(first!.requestId);
  });

  it("separates learners and rejects an intent from a signed-out session", async () => {
    const saved = storage();
    const epoch = deviceStudyEpoch(),
      metadata = { responseMs: null, retryOf: null };
    const a = await rememberPracticeSubmission(
      "a".repeat(24),
      "exercise:hash",
      "answer",
      epoch,
      metadata,
    );
    const b = await rememberPracticeSubmission(
      "b".repeat(24),
      "exercise:hash",
      "answer",
      epoch,
      metadata,
    );
    expect(a!.requestId).not.toBe(b!.requestId);
    endDraftSession();
    expect(saved.size).toBe(0);
    expect(
      await rememberPracticeSubmission(
        "a".repeat(24),
        "exercise:hash",
        "answer",
        epoch,
        metadata,
      ),
    ).toBeNull();
    expect(saved.size).toBe(0);
  });
});
describe("drafts after sign-out", () => {
  it("prevents a stale composer from recreating a local draft and allows a new authenticated session", () => {
    const storage = new Map<string, string>(),
      local = {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      };
    // Object.keys must expose the real storage keys as browsers do.
    const proxy = new Proxy(local, {
      ownKeys: () => [...storage.keys()],
      getOwnPropertyDescriptor: () => ({
        enumerable: true,
        configurable: true,
      }),
    });
    vi.stubGlobal("localStorage", proxy);
    vi.stubGlobal("window", new EventTarget());
    const key = draftKey("a".repeat(24), "tutor:new:all");
    beginDraftSession();
    writeLocalDraft(key, "Ein Entwurf");
    expect(storage.has(key)).toBe(true);
    endDraftSession();
    expect(storage.has(key)).toBe(false);
    writeLocalDraft(key, "Ein später Entwurf");
    expect(storage.has(key)).toBe(false);
    beginDraftSession();
    writeLocalDraft(key, "Neue Sitzung");
    expect(storage.has(key)).toBe(true);
    clearLocalDrafts();
    expect(storage.size).toBe(0);
  });
});
