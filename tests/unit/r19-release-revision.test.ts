import { describe, expect, it } from "vitest";
import release from "@/content/r19/release.json";
import transition from "@/content/r19/cutover-compatibility.json";
import { isServedR19Revision } from "@/lib/r19/release-revision";

describe("atomic book publication", () => {
  it("serves the complete prepared and live revisions but rejects a mixture of their source and goal digests", () => {
    const active = release.source_lock.corpus_sha256,
      goals = release.objectives_sha256;
    const old = transition.previous;
    expect([active, goals]).not.toEqual([
      old.corpusSha256,
      old.objectivesSha256,
    ]);
    expect(isServedR19Revision(active, goals)).toBe(true);
    expect(isServedR19Revision(old.corpusSha256, old.objectivesSha256)).toBe(
      true,
    );
    expect(isServedR19Revision(active, old.objectivesSha256)).toBe(false);
    expect(isServedR19Revision(old.corpusSha256, goals)).toBe(false);
    expect(isServedR19Revision("0".repeat(64), goals)).toBe(false);
  });
});
