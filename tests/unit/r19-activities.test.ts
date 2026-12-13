import { beforeAll, describe, expect, it } from "vitest";
import { loadR19Activities } from "../../tools/masterbook/r19-activities.mjs";
describe("new R19 practice content", () => {
  let bundle: Awaited<ReturnType<typeof loadR19Activities>>;
  beforeAll(async () => {
    bundle = await loadR19Activities();
  });
  it("binds guided practice to every authored goal without claiming formal assessment", () => {
    const open = bundle.bank.items.filter(
      (item) => item.kind === "open_feedback",
    );
    expect(new Set(open.map((item) => item.objective_id)).size).toBe(
      bundle.contract.objectives.length,
    );
    expect(
      open.every(
        (item) =>
          item.options.length === 0 && item.correct_option_order === null,
      ),
    ).toBe(true);
    expect(bundle.bank.policy.open_is_formal_assessment).toBe(false);
  });
  it("uses source-checked, single-goal items with balanced closed keys", () => {
    const closed = bundle.bank.items.filter((item) => item.kind === "closed");
    expect(closed.length).toBeGreaterThan(0);
    expect(
      closed.filter((item) => item.correct_option_order === 1).length,
    ).toBe(closed.filter((item) => item.correct_option_order === 2).length);
    expect(
      bundle.bank.items.every(
        (item) =>
          item.source_refs.length > 0 && item.content_sha256.length === 64,
      ),
    ).toBe(true);
    expect(new Set(bundle.bank.items.map((item) => item.id)).size).toBe(
      bundle.bank.items.length,
    );
  });
  it("keeps valid German alternatives within the exact question's meaning and register", () => {
    const item = (code: string) =>
      bundle.bank.items.find(
        (item) => item.objective_code === code && item.kind === "closed",
      )!;
    expect(item("R19-O-003").prompt_markdown).toContain("Fiille başlayan nötr");
    expect(item("R19-O-003").explanation_tr).toContain("yükselen tonla");
    expect(item("R19-O-030").explanation_tr).toContain(
      "Eine Ärztin mit viel Erfahrung ifadesi de dilbilgisel olarak doğrudur",
    );
    expect(item("R19-O-030").explanation_tr).not.toMatch(/(?:Birinci|İkinci) cümle/u);
    expect(item("R19-O-117").prompt_markdown).toContain("vurgusuz");
    const valency = item("R19-O-396");
    expect(
      valency.options.find(
        (option: { option_order: number; option_text: string }) =>
          option.option_order === valency.correct_option_order,
      )?.option_text,
    ).toBe("Ich achte auf die Tischregeln. / Ich beachte die Tischregeln.");
  });
});
