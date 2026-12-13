import "server-only";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { createAdminClient } from "@/lib/supabase/admin";
import type { MemberClient } from "@/lib/supabase/server";
import { stateSchema, bundleSchema } from "./types";
import { ApiError, dbResult } from "@/lib/validation/http";
import {
  updateMastery,
  type MasteryState,
} from "@/lib/learning-engine/mastery";
import type { Grade } from "@/lib/validation/inputs";
export async function rateLimit(
  bucket: "tutor" | "grade" | "submit",
  verifiedDb?: MemberClient,
) {
  const db = verifiedDb ?? (await getMember()).db;
  if (
    !dbResult(
      await db.rpc("consume_app_rate_limit", {
        p_bucket: bucket,
        p_limit: bucket === "submit" ? 100 : 20,
        p_window_seconds: 60,
      }),
      z.boolean(),
    )
  )
    throw new ApiError(
      429,
      "RATE_LIMIT",
      "Kısa sürede çok istek gönderdin. Bir dakika sonra tekrar dene.",
    );
}
export async function applyLearning(input: {
  attemptId: number;
  claimToken?: string;
  topicCode: string;
  performance: number;
  kind: "recognition" | "production";
  confidence: number;
  feedback: Record<string, unknown>;
  errors: Grade["errors"];
  provider: string;
  model: string;
  retryRequired?: boolean;
}) {
  const { db, userId } = await getMember();
  const admin = createAdminClient();
  for (let n = 0; n < 3; n++) {
    const bundle = dbResult(
      await db.rpc("get_objective_bundle", { p_topic_code: input.topicCode }),
      bundleSchema,
    );
    const current = dbResult(
      await db
        .from("user_objective_state")
        .select("*")
        .eq("user_id", userId)
        .eq("objective_id", bundle.objective.id)
        .maybeSingle(),
      stateSchema.nullable(),
    );
    const state: MasteryState = current ?? {
      status: "learning",
      mastery_score: 0,
      attempts_count: 0,
      correct_count: 0,
      streak_correct: 0,
      first_seen_at: null,
      first_unlocked_at: null,
      first_mastered_at: null,
      last_attempt_at: null,
      last_review_at: null,
      next_review_at: null,
      current_review_step: 0,
      updated_at: "",
    };
    if (!bundle.profile)
      throw new ApiError(503, "PROFILE_MISSING", "Tekrar profili yüklenemedi.");
    const result = updateMastery({
      state,
      performance: input.performance,
      kind: input.kind,
      confidence: input.confidence,
      offsets: bundle.profile.offsets,
      now: new Date(),
      threshold: bundle.eligibility.mastery_threshold,
      retryRequired: input.retryRequired,
    });
    const applied = await admin.rpc("apply_learning_result", {
      p_user_id: userId,
      p_attempt_id: input.attemptId,
      p_expected_updated_at: current?.updated_at ?? null,
      p_state: { ...result.state, objective_id: bundle.objective.id },
      p_is_review: result.isReview,
      p_errors: input.errors,
      p_feedback: {
        ...input.feedback,
        deterministicPerformance: input.performance,
      },
      p_provider: input.provider,
      p_model: input.model,
      p_claim_token: input.claimToken ?? null,
    });
    if (applied.error?.code === "40001") continue;
    dbResult(
      applied,
      z.object({ applied: z.boolean(), duplicate: z.boolean() }),
    );
    return { depth: result.depth, nextReviewAt: result.state.next_review_at };
  }
  throw new ApiError(
    409,
    "STATE_CHANGED",
    "Başka bir çalışma ilerlemeyi güncelledi; kaydedilmiş yanıtı tekrar değerlendir.",
  );
}
