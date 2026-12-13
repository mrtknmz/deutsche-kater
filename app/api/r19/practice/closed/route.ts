import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit, applyLearning } from "@/lib/db/actions";
import { checkedR19Activity } from "@/lib/r19/practice";
import { materialResult } from "@/lib/r19/source";
import { r19ClosedInput, r19FeedbackSchema } from "@/lib/r19/types";
import {
  apiFailure,
  apiJson,
  ApiError,
  parseBody,
  verifyOrigin,
} from "@/lib/validation/http";

export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const { db, userId } = await getMember();
    const input = await parseBody(request, r19ClosedInput);
    await rateLimit("submit");
    const activity = await checkedR19Activity(
      input.editionId,
      input.exerciseCode,
      input.contentHash,
    );
    if (activity.item.kind !== "closed")
      throw new ApiError(
        400,
        "INVALID_ACTIVITY",
        "Bu alıştırma için yazılı yanıt gerekiyor.",
      );
    const result = materialResult(
      await db.rpc("r19_submit_closed", {
        p_edition_id: input.editionId,
        p_exercise_code: input.exerciseCode,
        p_content_sha256: input.contentHash,
        p_selected_option_order: input.option,
        p_confidence: input.confidence,
        p_response_ms: input.responseMs,
        p_request_id: input.requestId,
      }),
      z.object({
        attempt_id: z.number().int().positive(),
        is_correct: z.boolean(),
        explanation_tr: z.string().nullable(),
      }),
    );
    const explanation =
      result.explanation_tr ??
      "Bu seçimi kitaptaki açıklamayla birlikte değerlendirebiliriz.";
    const measured =
      activity.practice.objective.assessment
        .closed_counts_toward_practice_state;
    if (measured) {
      await applyLearning({
        attemptId: result.attempt_id,
        topicCode: activity.practice.objective.code,
        performance: result.is_correct ? 1 : 0,
        kind: "recognition",
        confidence: input.confidence,
        feedback: {
          explanationTr: explanation,
          retryRequired: !result.is_correct,
        },
        errors: result.is_correct
          ? []
          : [
              {
                typeCode: "TASK_FULFILLMENT",
                excerpt:
                  activity.item.options.find(
                    (option) => option.option_order === input.option,
                  )?.option_text ?? "",
                correctedForm: "",
                explanationTr: explanation,
                severity: input.confidence >= 3 ? 3 : 2,
              },
            ],
        provider: "deterministic",
        model: "r19-closed-key-v1",
      });
    } else {
      const feedback = r19FeedbackSchema.parse({
        summaryTr: explanation,
        strengthsTr: [],
        suggestionsTr: [],
        correctedText: null,
        errors: [],
        retryRequired: !result.is_correct,
      });
      materialResult(
        await createAdminClient().rpc("r19_finish_feedback", {
          p_user_id: userId,
          p_edition_id: input.editionId,
          p_attempt_id: result.attempt_id,
          p_claim_token: null,
          p_feedback: feedback,
          p_provider: "deterministic",
          p_model: "r19-supporting-key-v1",
        }),
        z.object({ applied: z.boolean(), duplicate: z.boolean() }),
      );
    }
    return apiJson({
      saved: true,
      attemptId: result.attempt_id,
      isCorrect: result.is_correct,
      explanationTr: explanation,
      countsTowardPractice: measured,
    });
  } catch (error) {
    return apiFailure(error);
  }
}
