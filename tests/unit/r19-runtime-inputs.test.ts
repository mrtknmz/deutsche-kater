import { describe, expect, it } from "vitest";
import {
  r19ClosedInput,
  r19OpenInput,
  r19ReadingInput,
  r19FeedbackSchema,
} from "@/lib/r19/types";

const editionId = "45c52e21-1a5e-5055-b1e5-2d3035261c68";
const requestId = "11111111-1111-4111-8111-111111111111";
describe("R19 learner request boundaries", () => {
  it("separates reading and self-assessment from scores or user identity", () => {
    const reading = { editionId, topicCode: "R19-T-001", event: "read" };
    expect(r19ReadingInput.safeParse(reading).success).toBe(true);
    for (const extra of [
      { userId: requestId },
      { mastery: 1 },
      { selfAssessment: "comfortable" },
    ])
      expect(r19ReadingInput.safeParse({ ...reading, ...extra }).success).toBe(
        false,
      );
    expect(
      r19ReadingInput.safeParse({ ...reading, topicCode: "R19-O-001" }).success,
    ).toBe(false);
    expect(
      r19ReadingInput.safeParse({
        ...reading,
        event: "self_assessed",
        selfAssessment: "mastered",
      }).success,
    ).toBe(false);
  });
  it("binds captures to edition, item content and a replay identity", () => {
    const capture = {
      editionId,
      exerciseCode: "R19-ITEM-1",
      contentHash: "a".repeat(64),
      requestId,
      confidence: 3,
    };
    expect(
      r19ClosedInput.safeParse({ ...capture, option: 1, responseMs: 1000 })
        .success,
    ).toBe(true);
    expect(
      r19OpenInput.safeParse({ ...capture, response: "Ich lerne Deutsch." })
        .success,
    ).toBe(true);
    expect(
      r19ClosedInput.safeParse({
        ...capture,
        contentHash: "",
        option: 1,
        responseMs: 1000,
      }).success,
    ).toBe(false);
    expect(
      r19ClosedInput.safeParse({
        ...capture,
        option: 1,
        responseMs: 1000,
        isCorrect: true,
      }).success,
    ).toBe(false);
    expect(
      r19OpenInput.safeParse({
        ...capture,
        response: "Ich lerne Deutsch.",
        score: 1,
      }).success,
    ).toBe(false);
    expect(r19OpenInput.safeParse({ ...capture, response: "  " }).success).toBe(
      false,
    );
  });
  it("accepts teacher feedback while rejecting model-authored mastery and grades", () => {
    const feedback = {
      summaryTr: "Fiil doğru yerde.",
      strengthsTr: [],
      suggestionsTr: [],
      correctedText: null,
      errors: [],
      retryRequired: false,
    };
    expect(r19FeedbackSchema.safeParse(feedback).success).toBe(true);
    for (const name of [
      "score",
      "mastery",
      "deterministicPerformance",
      "state",
      "readiness",
    ])
      expect(
        r19FeedbackSchema.safeParse({ ...feedback, [name]: 1 }).success,
      ).toBe(false);
    expect(
      r19FeedbackSchema.safeParse({ ...feedback, summaryTr: " " }).success,
    ).toBe(false);
  });
});
