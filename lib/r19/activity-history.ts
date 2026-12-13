import "server-only";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { R19_EDITION_ID, materialResult } from "./source";
export const historicalActivity = z.object({
  id: z.uuid(),
  code: z.string(),
  kind: z.enum(["closed", "open_feedback"]),
  content_sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  prompt_markdown: z.string(),
  options: z.array(
    z.object({
      id: z.uuid(),
      option_order: z.number().int().positive(),
      option_text: z.string(),
    }),
  ),
});
/** RLS additionally requires this member's submitted attempt for this exact hash. */
export async function readHistoricalActivity(exerciseId: string, hash: string) {
  const { db } = await getMember();
  const result = materialResult(
    await db
      .from("r19_activity_versions")
      .select("payload")
      .eq("exercise_id", exerciseId)
      .eq("content_sha256", hash)
      .eq("material_edition_id", R19_EDITION_ID)
      .maybeSingle(),
    z.object({ payload: historicalActivity }).nullable(),
  );
  return result?.payload.id === exerciseId &&
    result.payload.content_sha256 === hash
    ? result.payload
    : null;
}

const legacyInvitations: Record<string, string> = {
  FORM_MEANING:
    "Günlük hayatından bir düşünceyi bu yapıyla Almanca ifade edebilirsin. Ne anlatmak istediğini Türkçe de eklersen, seçtiğin biçim ve anlam üzerine birlikte daha ayrıntılı konuşabiliriz.",
  LEXICAL_CONTEXT:
    "Bu sözcük veya kalıpların kullanılabileceği bir durum düşünelim. O durumda söyleyebileceğin bir iki Almanca cümle yazabilirsin; hangi anlamı kastettiğini Türkçe de ekleyebilirsin.",
  READING_INTERPRETATION:
    "Kitaptan seçtiğin kısa bir örnekte ne anlatıldığını kendi Türkçenle açıklayabilirsin. Örneği ve anlamı taşıyan Almanca sözcük ya da bağlantıyı da yanıtına eklemen, metni birlikte yorumlamamıza yardımcı olur.",
  WRITTEN_COMMUNICATION:
    "Bu iletişim amacına uygun kısa bir Almanca metin yazabilirsin. Kime yazdığını ve ne iletmek istediğini kısaca belirtmen, dil ve üslup üzerinde daha somut konuşmamızı sağlar.",
  SPOKEN_INTERACTION:
    "Bu durumda konuşurken söyleyebileceğin sözleri Almanca yazabilirsin. İstersen konuşmayı kendi kendine sesli de prova edebilirsin; buradaki yorum yalnızca yazdığın sözlere dayanacak.",
};

/** Keep the exact old task, while hiding the legacy internal scope paragraph. */
export function historicalQuestionText(item: {
  kind: string;
  prompt_markdown: string;
}) {
  if (item.kind === "open_feedback") {
    const invitation = Object.values(legacyInvitations).find((text) =>
      item.prompt_markdown.endsWith("\n\n" + text),
    );
    if (invitation) return invitation;
  }
  return item.prompt_markdown;
}
