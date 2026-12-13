import { describe, expect, it } from "vitest";
import {
  shouldRenderStructuredKey,
  tokensFor,
} from "@/components/markdown";

describe("structured content visibility boundary", () => {
  it("hides protected answer/model fields until a gated review", () => {
    for (const key of [
      "answer",
      "transcript",
      "patient_card",
      "model_after_submission",
      "guided_model_after_submission_not_assessed",
    ]) {
      expect(shouldRenderStructuredKey(key, false)).toBe(false);
      expect(shouldRenderStructuredKey(key, true)).toBe(true);
    }
  });

  it("keeps learner-facing fields visible and metadata suppressed", () => {
    expect(shouldRenderStructuredKey("task", false)).toBe(true);
    expect(shouldRenderStructuredKey("criteria", false)).toBe(true);
    expect(shouldRenderStructuredKey("mode", false)).toBe(false);
    expect(shouldRenderStructuredKey("source_codes", true)).toBe(false);
  });

  it("covers the new contrast and transfer pronunciation targets", () => {
    expect(tokensFor("A1-AUS-004", "Buch, auch, machen, Loch")).toEqual([
      "Buch",
      "auch",
      "machen",
      "Loch",
    ]);
    expect(
      tokensFor("FSP-AUS-001", "Bisoprolol fünf Milligramm einmal täglich"),
    ).toEqual(["Bisoprolol", "fünf", "Milligramm", "täglich"]);
    expect(
      tokensFor("FSP-AUS-001", "Metoprolol fünfzig Milligramm einmal täglich"),
    ).toEqual(["Metoprolol", "fünfzig", "Milligramm", "täglich"]);
    expect(
      tokensFor(
        "FSP-AUS-002",
        "Das dauert nur ein paar Minuten. Der Vorgang dauert voraussichtlich wenige Minuten.",
      ),
    ).toEqual([
      "Das dauert nur ein paar Minuten.",
      "Der Vorgang dauert voraussichtlich wenige Minuten.",
    ]);
    expect(tokensFor("A1-AUS-007", "Arbeit ARbeit aufstehen AUFstehen")).toEqual([
      "Arbeit",
      "aufstehen",
    ]);
  });
});
