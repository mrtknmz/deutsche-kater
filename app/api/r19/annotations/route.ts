import { getMember } from "@/lib/auth/member";
import { rateLimit } from "@/lib/db/actions";
import { annotationInput, personalAnnotation } from "@/lib/r19/annotations";
import { getPersonalAnnotations } from "@/lib/r19/personal";
import { R19_EDITION_ID, materialResult } from "@/lib/r19/source";
import { r19TopicCode } from "@/lib/r19/types";
import {
  apiFailure,
  apiJson,
  ApiError,
  parseBody,
  verifyOrigin,
} from "@/lib/validation/http";
import { patientIdentifierSignals } from "@/lib/validation/privacy";

export async function GET(request: Request) {
  try {
    const member = await getMember();
    const value = new URL(request.url).searchParams.get("topic");
    const topic = r19TopicCode.safeParse(value);
    if (!topic.success)
      throw new ApiError(400, "INVALID_TOPIC", "Notun dersini seçebilirsin.");
    const result = await getPersonalAnnotations(
      { topicCode: topic.data },
      member,
    );
    return apiJson(result.entries);
  } catch (error) {
    return apiFailure(error);
  }
}

export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const { db } = await getMember();
    const input = await parseBody(request, annotationInput);
    if (input.editionId !== R19_EDITION_ID)
      throw new ApiError(
        409,
        "MATERIAL_CHANGED",
        "Ders güncellendi. Sayfayı yenileyerek devam edebilirsin.",
      );
    if (input.note && patientIdentifierSignals(input.note).length)
      throw new ApiError(
        400,
        "PATIENT_IDENTIFIER",
        "Kişisel hasta bilgisi yerine anonim bir örnek kullanabilirsin.",
      );
    await rateLimit("submit", db);
    const result = await db.rpc("r19_save_personal_annotation", {
      p_edition_id: input.editionId,
      p_topic_code: input.topicCode,
      p_source_id: input.sourceId,
      p_expected_revision: input.expectedRevision,
      p_note_text: input.note ?? null,
      p_bookmarked: input.bookmarked ?? null,
    });
    if (["40001", "PT409"].includes(result.error?.code ?? ""))
      throw new ApiError(
        409,
        "ANNOTATION_CHANGED",
        "Notun başka bir yerde güncellendi. Metnin burada duruyor; notu yeniden açarak devam edebilirsin.",
      );
    if (result.error?.code === "22023")
      throw new ApiError(
        400,
        "INVALID_NOTE_SOURCE",
        "Notun bu dersin bir bölümüne bağlı olmalı.",
      );
    if (result.error?.code === "55000")
      throw new ApiError(
        409,
        "MATERIAL_CHANGED",
        "Ders güncellendi. Sayfayı yenileyerek devam edebilirsin.",
      );
    return apiJson({
      saved: materialResult(result, personalAnnotation.nullable()),
    });
  } catch (error) {
    return apiFailure(error);
  }
}
