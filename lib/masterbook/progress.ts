import "server-only";
import { cache } from "react";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { dbResult } from "@/lib/validation/http";
import { MASTERBOOK_SECTIONS } from "./catalog";

const progressSchema = z.object({
  chapter_id: z.string(),
  first_opened_at: z.string().nullable(),
  last_opened_at: z.string().nullable(),
  open_count: z.number().int().nonnegative(),
  read_at: z.string().nullable(),
});

const progressEventResultSchema = progressSchema;
const progressEventSchema = z.object({
  chapterId: z.string().regex(/^(start|chapter-(0[1-9]|1[0-9]))$/),
  event: z.enum(["opened", "read"]),
});

export type MasterbookProgress = z.infer<typeof progressSchema>;

export const getMasterbookSections = cache(async () => {
  const { db, userId } = await getMember();
  const rows = dbResult(
    await db
      .from("masterbook_chapter_progress")
      .select("chapter_id,first_opened_at,last_opened_at,open_count,read_at")
      .eq("user_id", userId),
    z.array(progressSchema),
  );
  const byId = new Map(rows.map((row) => [row.chapter_id, row]));
  return MASTERBOOK_SECTIONS.map((section) => ({
    ...section,
    progress: byId.get(section.id) ?? null,
  }));
});

export async function recordMasterbookEvent(
  chapterId: string,
  event: "opened" | "read",
) {
  const input = progressEventSchema.parse({ chapterId, event });
  const { db } = await getMember();
  return dbResult(
    await db.rpc("record_masterbook_chapter_event", {
      p_chapter_id: input.chapterId,
      p_event: input.event,
    }),
    progressEventResultSchema,
  );
}
