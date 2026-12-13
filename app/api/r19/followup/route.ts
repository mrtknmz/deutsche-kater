import { requirePremium } from "@/lib/billing/access";
import { after } from "next/server";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { rateLimit } from "@/lib/db/actions";
import {
  apiFailure,
  apiJson,
  ApiError,
  parseBody,
  verifyOrigin,
} from "@/lib/validation/http";
import { patientIdentifierSignals } from "@/lib/validation/privacy";
import { R19_EDITION_ID } from "@/lib/r19/source";
import { followupReply, followupTask } from "@/lib/r19/personal-learning-types";
import {
  listLearningRecords,
  readLearningRecord,
} from "@/lib/r19/personal-learning-store";
import {
  getFollowupPreparation,
  prepareFollowup,
  respondFollowup,
} from "@/lib/r19/targeted-learning";
export const maxDuration = 120;

const input = z.discriminatedUnion("action", [
  z
    .object({
      editionId: z.uuid(),
      action: z.literal("prepare"),
      attemptId: z.number().int().positive(),
      requestId: z.uuid(),
      background: z.boolean().default(false),
    })
    .strict(),
  z
    .object({
      editionId: z.uuid(),
      action: z.literal("respond"),
      key: z.uuid(),
      stage: z.number().int().min(0).max(1),
      practiceOnly: z.boolean().default(false),
      response: z.string().trim().min(3).max(12000),
      requestId: z.uuid(),
    })
    .strict(),
]);
export async function GET(request: Request) {
  try {
    await getMember();
    const q = new URL(request.url).searchParams,
      key = q.get("key");
    if (q.has("attempt")) {
      const attemptId = z.coerce
        .number()
        .int()
        .positive()
        .parse(q.get("attempt"));
      if (q.get("withPractice") !== "1") {
        const { entries } = await listLearningRecords(
          "followup",
          followupTask,
          {
            limit: 1,
            originAttemptId: attemptId,
          },
        );
        return apiJson(entries[0] ?? null);
      }
      const preparation = await getFollowupPreparation(attemptId);
      const { task } = preparation;
      const practice =
        task?.value?.stage === 1
          ? ((
              await listLearningRecords("workspace", followupReply, {
                limit: 1,
                followupPracticeTask: task.key,
              })
            ).entries[0] ?? null)
          : null;
      return apiJson({ ...preparation, practice });
    }
    return apiJson(
      key
        ? await readLearningRecord(
            "followup",
            z.uuid().parse(key),
            followupTask,
          )
        : await listLearningRecords("followup", followupTask, {
            limit: 100,
            dueAt: q.get("due") === "1" ? new Date().toISOString() : undefined,
          }),
    );
  } catch (error) {
    return apiFailure(error);
  }
}
export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    await requirePremium(await getMember());
    const body = await parseBody(request, input);
    if (body.editionId !== R19_EDITION_ID)
      throw new ApiError(
        409,
        "MATERIAL_CHANGED",
        "Kaynak güncellendi. Sayfayı yenileyebilirsin.",
      );
    if (
      body.action === "respond" &&
      patientIdentifierSignals(body.response).length
    )
      throw new ApiError(
        400,
        "PATIENT_IDENTIFIER",
        "Kişisel hasta bilgisi yerine anonim bir örnek kullanabilirsin.",
      );
    await rateLimit("tutor");
    if (body.action === "respond")
      return apiJson(await respondFollowup(body, request.signal));
    const result = await prepareFollowup(body.attemptId, body.requestId, after);
    if (body.background)
      return apiJson(result, result.preparation === "preparing" ? 202 : 200);
    if (result.task) return apiJson(result.task);
    if (result.preparation === "preparing")
      throw new ApiError(
        409,
        "FOLLOWUP_PREPARING",
        "Çalışma hazırlanıyor. Birazdan bu yanıtı yeniden açabilirsin.",
      );
    throw new ApiError(
      503,
      "FOLLOWUP_UNAVAILABLE",
      "Çalışma hazırlanamadı. Yeniden deneyebilirsin.",
    );
  } catch (error) {
    return apiFailure(error);
  }
}
