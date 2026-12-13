import "server-only";
import { z } from "zod";
import { getMember, type AuthenticatedMember } from "@/lib/auth/member";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, dbResult } from "@/lib/validation/http";
import { vocabularyEntries, vocabularyEntry, vocabularyHash } from "./source";

export const vocabularyMark = z.object({
  id: z.string().regex(/^g-[a-f0-9]{20}$/u),
  marked: z.boolean(),
  revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
});
const storedMark = vocabularyMark
  .omit({ id: true })
  .extend({ entry_id: vocabularyMark.shape.id });

export async function getVocabularyMarks() {
  const { db, userId } = await getMember();
  const records: z.infer<typeof vocabularyMark>[] = [];
  // Do not silently truncate a large personal list at PostgREST's row limit.
  for (let offset = 0; offset <= vocabularyEntries.length; offset += 500) {
    const rows = dbResult(
      await db
        .from("wortliste_marks")
        .select("entry_id,marked,revision")
        .eq("user_id", userId)
        .eq("corpus_hash", vocabularyHash)
        .order("entry_id")
        .range(offset, offset + 499),
      z.array(storedMark),
    );
    for (const row of rows)
      if (vocabularyEntry(row.entry_id))
        records.push({
          id: row.entry_id,
          marked: row.marked,
          revision: row.revision,
        });
    if (rows.length < 500) break;
  }
  return { hash: vocabularyHash, records };
}

export async function setVocabularyMark(
  input: {
    hash: string;
    id: string;
    marked: boolean;
    expectedRevision: number;
  },
  member: AuthenticatedMember,
) {
  const { userId } = member;
  if (input.hash !== vocabularyHash)
    throw new ApiError(
      409,
      "VOCABULARY_CHANGED",
      "Kelime listesi güncellendi. Sayfayı yenileyebilirsin.",
    );
  if (!vocabularyEntry(input.id))
    throw new ApiError(404, "WORD_NOT_FOUND", "Bu kelime bulunamadı.");
  const result = await createAdminClient().rpc("wortliste_set_mark", {
    p_user_id: userId,
    p_corpus_hash: vocabularyHash,
    p_entry_id: input.id,
    p_marked: input.marked,
    p_expected_revision: input.expectedRevision,
  });
  if (result.error?.code === "PT409")
    throw new ApiError(
      409,
      "WORD_MARK_CHANGED",
      "İşaretin başka bir sekmede güncellendi. Güncel listeyi görüyorsun.",
    );
  return { hash: vocabularyHash, record: dbResult(result, vocabularyMark) };
}
