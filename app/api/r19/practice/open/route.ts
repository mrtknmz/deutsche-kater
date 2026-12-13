import { requirePremium } from "@/lib/billing/access";
import { after } from "next/server";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { createAdminClient } from "@/lib/supabase/admin";
import type { MemberClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/db/actions";
import { checkedR19Activity, r19FeedbackReference } from "@/lib/r19/practice";
import { generateR19Feedback } from "@/lib/ai/r19-feedback";
import { materialResult, R19_EDITION_ID } from "@/lib/r19/source";
import { contentHash, r19OpenInput, r19FeedbackSchema } from "@/lib/r19/types";
import { patientIdentifierSignals } from "@/lib/validation/privacy";
import {
  apiFailure,
  apiJson,
  ApiError,
  parseBody,
  verifyOrigin,
} from "@/lib/validation/http";

export const maxDuration = 180;
export const runtime = "nodejs";

const leaseMs = 120_000;
const attemptId = z.number().int().positive();
const storedFeedback = r19FeedbackSchema.extend({
  assessmentDimension: z
    .enum(["supporting_knowledge", "formative_response"])
    .optional(),
});
const openRequest = z.union([
  r19OpenInput,
  z.object({ retryAttemptId: attemptId }).strict(),
]);
const retryRow = z.object({
  response_text: z.string().min(3).max(12000),
  material_content_sha256: contentHash,
  exercise: z.object({ code: z.string() }),
});
const statusRow = z.object({
  id: attemptId,
  grading_status: z.enum(["pending", "grading", "graded", "failed"]),
  grading_claimed_at: z.string().nullable(),
  submitted_at: z.string(),
  grading_feedback: z.unknown(),
  state_applied_at: z.string().nullable(),
  material_content_sha256: contentHash,
});
type StatusRow = z.infer<typeof statusRow>;
type Lease = { attemptId: number; token: string; userId: string };
type Activity = Awaited<ReturnType<typeof checkedR19Activity>>;
type Admin = ReturnType<typeof createAdminClient>;

function unavailable() {
  return new ApiError(404, "ATTEMPT_NOT_FOUND", "Bu yazılı yanıt bulunamadı.");
}
async function loadRetry(db: MemberClient, userId: string, id: number) {
  // Use the member client and its row policy before any privileged write.
  const saved = materialResult(
    await db
      .from("exercise_attempts")
      .select(
        "response_text,material_content_sha256,exercise:exercises!inner(code)",
      )
      .eq("id", id)
      .eq("user_id", userId)
      .eq("material_edition_id", R19_EDITION_ID)
      .eq("exercise.material_activity_kind", "open_feedback")
      .not("submitted_at", "is", null)
      .maybeSingle(),
    retryRow.nullable(),
  );
  if (!saved) throw unavailable();
  return {
    editionId: R19_EDITION_ID,
    exerciseCode: saved.exercise.code,
    contentHash: saved.material_content_sha256,
    response: saved.response_text,
  };
}
async function loadStatus(db: MemberClient, userId: string, id: number) {
  const saved = materialResult(
    await db
      .from("exercise_attempts")
      .select(
        "id,grading_status,grading_claimed_at,submitted_at,grading_feedback,state_applied_at,material_content_sha256,exercise:exercises!inner(material_activity_kind)",
      )
      .eq("id", id)
      .eq("user_id", userId)
      .eq("material_edition_id", R19_EDITION_ID)
      .eq("exercise.material_activity_kind", "open_feedback")
      .not("submitted_at", "is", null)
      .maybeSingle(),
    statusRow.nullable(),
  );
  if (!saved) throw unavailable();
  return saved;
}
function waiting(id: number, retryable = false) {
  return {
    saved: true as const,
    attemptId: id,
    pending: true as const,
    feedback: null,
    retryable,
    message: retryable
      ? "Yanıtın kayıtlı. Yorumu yeniden isteyebilirsin."
      : "Yanıtın kaydedildi. Yorum hazırlanıyor.",
  };
}
function ready(saved: StatusRow) {
  const { assessmentDimension: _, ...feedback } = storedFeedback.parse(
    saved.grading_feedback,
  );
  void _;
  return { saved: true, attemptId: saved.id, pending: false, feedback };
}
function expired(saved: StatusRow, now = Date.now()) {
  return (
    saved.grading_status === "grading" &&
    (!saved.grading_claimed_at ||
      Date.parse(saved.grading_claimed_at) < now - leaseMs)
  );
}

export async function GET(request: Request) {
  try {
    const { db, userId } = await getMember();
    const id = z
      .string()
      .regex(/^[1-9]\d{0,15}$/u)
      .transform(Number)
      .pipe(attemptId)
      .parse(new URL(request.url).searchParams.get("attemptId"));
    const saved = await loadStatus(db, userId, id);
    if (saved.state_applied_at) return apiJson(ready(saved));
    try {
      await requirePremium({ db, userId });
    } catch (error) {
      if (error instanceof ApiError && error.status === 402)
        return apiJson({
          ...waiting(id, true),
          message:
            "Yanıtın kaydedildi. Öğretmen yorumu Premium üyelikle açılır.",
        });
      throw error;
    }
    const retryable =
      saved.grading_status === "failed" ||
      expired(saved) ||
      (saved.grading_status === "pending" &&
        Date.parse(saved.submitted_at) < Date.now() - leaseMs);
    return apiJson(waiting(id, retryable));
  } catch (error) {
    return apiFailure(error);
  }
}

async function release(admin: Admin, lease: Lease) {
  try {
    const result = await admin
      .from("exercise_attempts")
      .update({ grading_status: "failed" })
      .eq("id", lease.attemptId)
      .eq("user_id", lease.userId)
      .eq("material_edition_id", R19_EDITION_ID)
      .eq("grading_status", "grading")
      .eq("grading_claim_token", lease.token);
    if (result.error) console.error("r19_feedback_lease_release_failed");
  } catch {
    console.error("r19_feedback_lease_release_failed");
  }
}

async function finish(
  admin: Admin,
  db: MemberClient,
  lease: Lease,
  activity: Activity,
  response: string,
) {
  try {
    const [reference, taxonomyResult] = await Promise.all([
      r19FeedbackReference(activity, db),
      db.from("error_types").select("code"),
    ]);
    const taxonomy = materialResult(
      taxonomyResult,
      z.array(z.object({ code: z.string() })),
    ).map((error) => error.code);
    // The learner's navigation or disconnected browser must not cancel the saved job.
    const generated = await generateR19Feedback(
      {
        exerciseCode: activity.item.code,
        task: activity.item.prompt_markdown,
        response,
        reference,
        taxonomy,
      },
      AbortSignal.timeout(60_000),
    );
    materialResult(
      await admin.rpc("r19_finish_feedback", {
        p_user_id: lease.userId,
        p_edition_id: R19_EDITION_ID,
        p_attempt_id: lease.attemptId,
        p_claim_token: lease.token,
        p_feedback: generated.feedback,
        p_provider: generated.provider,
        p_model: generated.model,
      }),
      z.object({ feedback: storedFeedback }),
    );
  } catch (error) {
    await release(admin, lease);
    console.error("r19_feedback_background_failed", {
      code: error instanceof ApiError ? error.code : "FEEDBACK_REQUEST_FAILED",
    });
  }
}

export async function POST(request: Request) {
  let savedId: number | undefined;
  let claimedLease: Lease | undefined;
  let admin: Admin | undefined;
  try {
    verifyOrigin(request);
    const { db, userId } = await getMember();
    const body = await parseBody(request, openRequest);
    await rateLimit("grade", db);
    const input =
      "retryAttemptId" in body
        ? await loadRetry(db, userId, body.retryAttemptId)
        : body;
    if (patientIdentifierSignals(input.response).length)
      throw new ApiError(
        400,
        "PATIENT_IDENTIFIER",
        "Kişisel hasta bilgisi yerine anonim bir örnekle devam edebiliriz.",
      );
    const activity = await checkedR19Activity(
      input.editionId,
      input.exerciseCode,
      input.contentHash,
    );
    if (activity.item.kind !== "open_feedback")
      throw new ApiError(
        400,
        "INVALID_ACTIVITY",
        "Bu alıştırmada seçeneklerden biri işaretleniyor.",
      );
    savedId =
      "retryAttemptId" in body
        ? body.retryAttemptId
        : materialResult(
            await db.rpc("r19_submit_open", {
              p_edition_id: body.editionId,
              p_exercise_code: body.exerciseCode,
              p_content_sha256: body.contentHash,
              p_response: body.response,
              p_confidence: body.confidence,
              p_request_id: body.requestId,
              p_retry_of: body.retryOf,
            }),
            attemptId,
          );
    const saved = await loadStatus(db, userId, savedId);
    if (saved.material_content_sha256 !== input.contentHash)
      throw new ApiError(
        409,
        "MATERIAL_CHANGED",
        "Alıştırma güncellendi. Yanıtın korunuyor.",
      );
    if (saved.state_applied_at) return apiJson(ready(saved));
    const now = Date.now();
    if (saved.grading_status === "grading" && !expired(saved, now))
      return apiJson(waiting(savedId), 202);

    // Writing and saving are free. Gate only the AI feedback worker.
    try {
      await requirePremium({ db, userId });
    } catch (error) {
      if (error instanceof ApiError && error.status === 402) {
        return apiJson(
          {
            ...waiting(savedId, true),
            code: error.code,
            error: error.message,
            message:
              "Yanıtın kaydedildi. Öğretmen yorumu Premium üyelikle açılır.",
          },
          402,
        );
      }
      throw error;
    }
    admin = createAdminClient();
    if (saved.grading_status === "grading") {
      const stale = admin
        .from("exercise_attempts")
        .update({ grading_status: "failed" })
        .eq("id", savedId)
        .eq("user_id", userId)
        .eq("material_edition_id", R19_EDITION_ID)
        .eq("grading_status", "grading");
      materialResult(
        await (saved.grading_claimed_at
          ? stale.lt(
              "grading_claimed_at",
              new Date(now - leaseMs).toISOString(),
            )
          : stale.is("grading_claimed_at", null)),
        z.unknown(),
      );
    }
    const lease = { attemptId: savedId, token: crypto.randomUUID(), userId };
    claimedLease = lease;
    const claimed = materialResult(
      await admin
        .from("exercise_attempts")
        .update({
          grading_status: "grading",
          grading_claimed_at: new Date().toISOString(),
          grading_claim_token: lease.token,
        })
        .eq("id", lease.attemptId)
        .eq("user_id", userId)
        .eq("material_edition_id", R19_EDITION_ID)
        .eq("material_content_sha256", input.contentHash)
        .is("state_applied_at", null)
        .in("grading_status", ["pending", "failed"])
        .select("id")
        .maybeSingle(),
      z.object({ id: attemptId }).nullable(),
    );
    if (!claimed) return apiJson(waiting(savedId), 202);
    const workerAdmin = admin;
    after(() => finish(workerAdmin, db, lease, activity, input.response));
    return apiJson(waiting(savedId), 202);
  } catch (error) {
    if (admin && claimedLease) await release(admin, claimedLease);
    if (
      savedId !== undefined &&
      !(error instanceof ApiError && error.status === 404)
    ) {
      console.error("r19_feedback_schedule_failed", {
        code:
          error instanceof ApiError ? error.code : "FEEDBACK_REQUEST_FAILED",
      });
      return apiJson(waiting(savedId, true), 202);
    }
    return apiFailure(error);
  }
}
