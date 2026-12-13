import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { getR19Catalog, R19_EDITION_ID } from "@/lib/r19/source";
import {
  getTutorConversation,
  getTutorHistoryPage,
} from "@/lib/r19/tutor-history";
import { r19TopicCode } from "@/lib/r19/types";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  apiFailure,
  ApiError,
  apiJson,
  parseBody,
  verifyOrigin,
} from "@/lib/validation/http";

const input = z
  .object({
    editionId: z.uuid(),
    confirm: z.literal(true),
    threadId: z.uuid().optional(),
  })
  .strict();

const queryInput = z
  .object({
    thread: z.uuid().optional(),
    q: z.string().trim().max(100).optional(),
    topic: r19TopicCode.optional(),
    page: z
      .string()
      .regex(/^[1-9]\d{0,3}$/u)
      .transform(Number)
      .optional(),
    before: z
      .string()
      .regex(/^[1-9]\d{0,15}$/u)
      .transform(Number)
      .pipe(z.number().int().positive())
      .optional(),
  })
  .refine((value) =>
    value.thread ? !value.topic && !value.page && !value.q : !value.before,
  );

export async function GET(request: Request) {
  try {
    await getMember();
    const search = new URL(request.url).searchParams;
    const parsed = queryInput.safeParse(Object.fromEntries(search));
    if (!parsed.success)
      throw new ApiError(
        400,
        "INVALID_HISTORY_QUERY",
        "Konuşma seçimi geçersiz.",
      );
    const { thread, topic, page, before, q } = parsed.data;
    const catalog = await getR19Catalog();
    if (thread) {
      const conversation = await getTutorConversation(catalog, {
        threadId: thread,
        before,
      });
      if (!conversation)
        throw new ApiError(
          404,
          "CONVERSATION_NOT_FOUND",
          "Bu konuşma bulunamadı.",
        );
      return apiJson(conversation);
    }
    if (topic && !catalog.topics.some((entry) => entry.code === topic))
      throw new ApiError(404, "TOPIC_NOT_FOUND", "Bu konu bulunamadı.");
    return apiJson(await getTutorHistoryPage(catalog, topic, page ?? 1, q));
  } catch (error) {
    return apiFailure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    verifyOrigin(request);
    const { userId } = await getMember();
    const { editionId, threadId } = await parseBody(request, input);
    if (editionId !== R19_EDITION_ID)
      throw new ApiError(
        409,
        "MATERIAL_CHANGED",
        "Ders içeriği güncellendi. Sayfayı yenileyebilirsin.",
      );
    const result = await createAdminClient().rpc("r19_delete_tutor_history", {
      p_user_id: userId,
      p_edition_id: editionId,
      p_thread_id: threadId ?? null,
    });
    if (result.error)
      throw new ApiError(
        503,
        "HISTORY_NOT_CLEARED",
        "Sohbet geçmişi temizlenemedi. Yeniden deneyebilirsin.",
      );
    if (threadId && result.data === 0)
      throw new ApiError(
        404,
        "CONVERSATION_NOT_FOUND",
        "Bu konuşma bulunamadı.",
      );
    return apiJson({ cleared: true });
  } catch (error) {
    return apiFailure(error);
  }
}
