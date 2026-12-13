import { z } from "zod";
import { getMember, type AuthenticatedMember } from "@/lib/auth/member";
import { rateLimit } from "@/lib/db/actions";
import {
  apiFailure,
  apiJson,
  ApiError,
  parseBody,
  verifyOrigin,
} from "@/lib/validation/http";
import { patientIdentifierSignals } from "@/lib/validation/privacy";
import { R19_EDITION_ID, readR19Topic } from "@/lib/r19/source";
import { readLessonNarration } from "@/lib/r19/narration-source";
import { readerPreferences } from "@/lib/r19/personal-learning-types";
import {
  commitLearning,
  readLearningRecord,
} from "@/lib/r19/personal-learning-store";
import { readyTimeline } from "@/lib/audio/ready-timeline";

const keySchema = z
  .string()
  .min(1)
  .max(240)
  .refine(
    (key) =>
      key === "reader" ||
      /^playback:R19-T-\d{3}:[a-f0-9]{64}$/u.test(key) ||
      /^draft:(?:practice:[\w-]+:[a-f0-9]{64}|tutor:(?:[a-f0-9-]{36}|new:(?:all|R19-T-\d{3}))|note:R19-T-\d{3}:(?:r19-t\d{3}-n\d{3})?|word:w-[a-f0-9]{28}:(?:recognition|writing|usage)|followup:[a-f0-9-]{36}:(?:[01]|early))$/u.test(
        key,
      ),
  );
const draftValue = z
  .object({
    text: z.string().max(12000),
    clientUpdatedAt: z.number().finite().nonnegative(),
  })
  .strict();
const playbackValue = z
  .object({
    position: z.number().finite().min(0).max(86400),
    duration: z.number().finite().positive().max(86400),
    speed: z.number().finite().min(0.5).max(2),
  })
  .strict()
  .refine((v) => v.position <= v.duration);
const input = z
  .object({
    editionId: z.uuid(),
    key: keySchema,
    expectedRevision: z.number().int().nonnegative(),
    value: z.unknown().nullable(),
  })
  .strict();

async function checkValue(
  key: string,
  value: unknown,
  member: AuthenticatedMember,
) {
  const { db, userId } = member;
  if (value === null) return null;
  if (key === "reader") return readerPreferences.strict().parse(value);
  if (key.startsWith("playback:")) {
    const [, topic, playbackId] = key.split(":");
    const current = await readLessonNarration(db, topic!);
    const recording = readyTimeline(current.planId);
    if (
      playbackId !==
      (recording?.guideSha256 ? recording.assetId : current.planId)
    )
      throw new ApiError(
        409,
        "MATERIAL_CHANGED",
        "Dersin sesi güncellendi. Yeniden açabilirsin.",
      );
    return playbackValue.parse(value);
  }
  const draft = draftValue.parse(value);
  if (patientIdentifierSignals(draft.text).length)
    throw new ApiError(
      400,
      "PATIENT_IDENTIFIER",
      "Kişisel hasta bilgisi yerine anonim bir örnek kullanabilirsin.",
    );
  if (key.startsWith("draft:practice:")) {
    const [, , code, hash] = key.split(":");
    const found = await db
      .from("exercises")
      .select("id")
      .eq("code", code)
      .eq("material_edition_id", R19_EDITION_ID)
      .eq("material_content_sha256", hash)
      .eq("is_published", true)
      .maybeSingle();
    if (found.error || !found.data)
      throw new ApiError(
        409,
        "MATERIAL_CHANGED",
        "Alıştırma güncellendi. Yerel taslağın korunuyor.",
      );
  } else if (
    key.startsWith("draft:tutor:") &&
    !key.startsWith("draft:tutor:new:")
  ) {
    const found = await db
      .from("tutor_threads")
      .select("id")
      .eq("id", key.slice(12))
      .eq("user_id", userId)
      .eq("material_edition_id", R19_EDITION_ID)
      .is("archived_at", null)
      .maybeSingle();
    if (found.error || !found.data)
      throw new ApiError(
        404,
        "CONVERSATION_NOT_FOUND",
        "Konuşma bulunamadı. Yerel taslağın korunuyor.",
      );
  } else if (key.startsWith("draft:note:")) {
    const [, , code, source] = key.split(":");
    const topic = await readR19Topic(db, code!);
    if (source && !topic.nodes.some((n) => n.id === source))
      throw new ApiError(
        400,
        "INVALID_SOURCE",
        "Notun bu dersin bir bölümüne bağlı olmalı.",
      );
  } else if (key.startsWith("draft:tutor:new:R19-T-"))
    await readR19Topic(db, key.slice(16));
  else if (key.startsWith("draft:word:") || key.startsWith("draft:followup:")) {
    const [, kind, target] = key.split(":");
    const found = await readLearningRecord(
      kind === "word" ? "word" : "followup",
      target!,
      z.unknown(),
      member,
    );
    if (!found.value)
      throw new ApiError(
        404,
        "DRAFT_TARGET_NOT_FOUND",
        "Bu çalışma bulunamadı. Yerel taslağın korunuyor.",
      );
  }
  return draft;
}
export async function GET(request: Request) {
  try {
    const member = await getMember();
    const key = keySchema.parse(new URL(request.url).searchParams.get("key"));
    return apiJson(
      await readLearningRecord("workspace", key, z.unknown(), member),
    );
  } catch (error) {
    return apiFailure(error);
  }
}
export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const member = await getMember();
    const body = await parseBody(request, input);
    if (body.editionId !== R19_EDITION_ID)
      throw new ApiError(
        409,
        "MATERIAL_CHANGED",
        "Kaynak güncellendi. Sayfayı yenileyebilirsin.",
      );
    await rateLimit("submit", member.db);
    const value = await checkValue(body.key, body.value, member);
    return apiJson(
      (
        await commitLearning(
          [
            {
              kind: "workspace",
              key: body.key,
              expectedRevision: body.expectedRevision,
              value,
            },
          ],
          member,
        )
      )[0],
    );
  } catch (error) {
    return apiFailure(error);
  }
}
