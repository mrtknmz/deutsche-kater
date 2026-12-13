import { describe, expect, it } from "vitest";
import {
  mcqSchema,
  parseStoredGrade,
  productionSchema,
  preferenceSchema,
  simulationSchema,
  gradeSchema,
} from "@/lib/validation/inputs";
import {
  verifyOrigin,
  parseBody,
  apiFailure,
  ApiError,
} from "@/lib/validation/http";
import { patientIdentifierSignals } from "@/lib/validation/privacy";
import { parseProductionGuide } from "@/lib/learning-engine/production-guide";
describe("server input boundaries", () => {
  const requestId = "11111111-1111-4111-8111-111111111111";
  it("rejects client-supplied mastery and correctness", () => {
    expect(
      mcqSchema.safeParse({
        exerciseCode: "A1-AUS-001__MCQ",
        option: 1,
        confidence: 2,
        responseMs: 500,
        requestId,
        mastery: 1,
        is_correct: true,
      }).success,
    ).toBe(false);
    expect(
      productionSchema.safeParse({
        topicCode: "A1-AUS-001",
        response: "Hallo",
        confidence: 2,
        requestId,
        score: 1,
      }).success,
    ).toBe(false);
  });
  it("does not accept protected preference thresholds", () =>
    expect(
      preferenceSchema.safeParse({
        daily_minutes_target: 180,
        preferred_study_time: null,
        fast_track_enabled: true,
        mastery_target: 0,
      }).success,
    ).toBe(false));
  it("accepts R19 study preferences and rejects invalid times and retired goal controls", () => {
    const base = {
      daily_minutes_target: 180,
      preferred_study_time: "19:30",
      fast_track_enabled: true,
    };
    expect(preferenceSchema.safeParse(base).success).toBe(true);
    expect(
      preferenceSchema.safeParse({ ...base, preferred_study_time: "99:99" })
        .success,
    ).toBe(false);
    expect(
      preferenceSchema.safeParse({ ...base, current_goal: "FSP" }).success,
    ).toBe(false);
  });
  it("allows a single changed preference without accepting an empty or privileged patch", () => {
    expect(preferenceSchema.parse({ preferred_study_time: "19:30" })).toEqual({
      preferred_study_time: "19:30",
    });
    expect(preferenceSchema.parse({ daily_minutes_target: 190 })).toEqual({
      daily_minutes_target: 190,
    });
    expect(
      preferenceSchema.safeParse({ fast_track_enabled: false }).success,
    ).toBe(true);
    for (const patch of [
      {},
      { mastery_target: 0 },
      { daily_minutes_target: 9 },
      { preferred_study_time: "99:99" },
    ])
      expect(preferenceSchema.safeParse(patch).success).toBe(false);
  });
  it("projects deterministic metadata before strict retry grade parsing", () => {
    const stored = {
      overallResult: "retry",
      criterionScores: [{ code: "C1", score: 40, evidence: "Beleg" }],
      errors: [],
      explanationTr: "Die Form muss noch gezielt überarbeitet werden.",
      retryRequired: true,
      retryTask: "Formuliere den Satz erneut.",
      deterministicPerformance: 0.4,
    };
    expect(parseStoredGrade(stored).retryTask).toBe(
      "Formuliere den Satz erneut.",
    );
  });
  it("normalizes both frozen production-guide shapes", () => {
    expect(
      parseProductionGuide({
        production_task: "Bir örnek üret.",
        mode: "mixed_closed_plus_production",
        threshold: "Üretim doğru.",
      }),
    ).toMatchObject({
      task: "Bir örnek üret.",
      criteria: expect.arrayContaining(["Hedef görevin doğrudan karşılanması"]),
      mode: "mixed_closed_plus_production",
      threshold: "Üretim doğru.",
    });
    expect(
      parseProductionGuide({
        task: "Bir cümle yaz.",
        criteria: ["Hedef yapı"],
        mode: "production",
      }),
    ).toEqual({
      task: "Bir cümle yaz.",
      criteria: ["Hedef yapı"],
      mode: "production",
    });
  });
  it("requires exactly one simulation response kind", () =>
    expect(
      simulationSchema.safeParse({
        taskCode: "GOE-FULL-01-L-T1-01",
        runId: requestId,
        response: "Text",
        selectedAnswer: "A",
      }).success,
    ).toBe(false));
  it("requires explicit same origin even on JSON requests", () => {
    expect(() =>
      verifyOrigin(
        new Request("https://app.test/api/test", {
          headers: { origin: "https://attacker.test" },
        }),
      ),
    ).toThrow();
    expect(() =>
      verifyOrigin(new Request("https://app.test/api/test")),
    ).toThrow();
    expect(() =>
      verifyOrigin(
        new Request("https://app.test/api/test", {
          headers: { origin: "https://app.test" },
        }),
      ),
    ).not.toThrow();
  });
  it("rejects non-JSON and oversized requests", async () => {
    await expect(
      parseBody(
        new Request("https://app.test", { method: "POST", body: "text" }),
        gradeSchema,
      ),
    ).rejects.toBeInstanceOf(ApiError);
    await expect(
      parseBody(
        new Request("https://app.test", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "x".repeat(65000),
        }),
        gradeSchema,
      ),
    ).rejects.toMatchObject({ status: 413 });
  });
  it("does not serialize raw provider errors", async () => {
    const r = apiFailure(new Error("private provider details"));
    expect(await r.text()).not.toContain("private provider details");
  });
  it.each([
    "Patientenname: Max Muster",
    "Geburtsdatum: 12.04.1970",
    "Telefon +49 170 1234567",
    "Hasta numarası 12345678901",
    "muster@example.test",
    "gerçek hastam bugün geldi",
  ])("detects obvious identifying information: %s", (text) =>
    expect(patientIdentifierSignals(text).length).toBeGreaterThan(0),
  );
  it("allows an ordinary synthetic clinical response", () =>
    expect(
      patientIdentifierSignals(
        "Der synthetische Patient ist 58 Jahre alt und berichtet über Brustschmerzen.",
      ),
    ).toEqual([]));
});
