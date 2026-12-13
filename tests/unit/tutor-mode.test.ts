import { describe, expect, it } from "vitest";
import { tutorModeInstruction } from "@/lib/ai/context";

describe("tutor mode instructions", () => {
  it("keeps Learn Mode authoritative when the persisted tail contains exam text", () => {
    const instruction = tutorModeInstruction("learn");
    expect(instruction).toContain("LEARN MODE");
    expect(instruction).toContain("scaffolded-help policy");
    expect(instruction).toContain("retry task");
  });

  it("keeps Exam Mode closed before submission", () => {
    const instruction = tutorModeInstruction("exam");
    expect(instruction).toContain("EXAM MODE");
    expect(instruction).toContain("Do not give hints");
    expect(instruction).toContain("answer keys");
  });

  it("lets Chat Mode answer outside the current objective", () => {
    const instruction = tutorModeInstruction("chat");
    expect(instruction).toContain("CHAT MODE");
    expect(instruction).toContain("outside the current curriculum objective");
  });
});
