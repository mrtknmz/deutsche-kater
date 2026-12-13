import { expect, it } from "vitest";
import {
  completedTutorTurns,
  hasTutorDirectiveProse,
} from "@/lib/ai/r19-tutor-turns";

it("rejects directives in teacher prose while preserving literal imperative translations", () => {
  expect(hasTutorDirectiveProse("Her gece için jede Nacht demelisin.")).toBe(
    true,
  );
  expect(hasTutorDirectiveProse("## İşlev: Zaman bildirir.")).toBe(true);
  expect(
    hasTutorDirectiveProse(
      "Nacht dişil bir isim; bu yüzden burada jede Nacht denir.",
    ),
  ).toBe(false);
  expect(
    hasTutorDirectiveProse(
      "Du sollst das sagen. — “Bunu söylemelisin.” Bu cümlede sollst bir beklenti aktarır.",
    ),
  ).toBe(false);
  expect(hasTutorDirectiveProse("“jede Nacht” demelisin.")).toBe(true);
});

it("leaves a cancelled question, an orphaned answer and the current replay out of Live context", () => {
  const question = (request_id: string) => ({
    request_id,
    role: "user" as const,
    message_text: "Question " + request_id,
  });
  const answer = (request_id: string) => ({
    request_id,
    role: "assistant" as const,
    message_text: "Answer " + request_id,
  });
  const finished = [question("completed"), answer("completed")];
  expect(
    completedTutorTurns(
      [
        answer("orphan"),
        question("completed"),
        question("cancelled"),
        answer("completed"),
        question("replay"),
        answer("replay"),
      ],
      "replay",
    ),
  ).toEqual(finished);
});
