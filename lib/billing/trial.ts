import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbResult } from "@/lib/validation/http";
import type { tutorSchema } from "@/lib/validation/inputs";

export async function reserveQuestion(
  userId: string,
  input: z.infer<typeof tutorSchema>,
) {
  // The first response can assign a new thread ID. Keep that retry free.
  const hash = createHash("sha256")
    .update(JSON.stringify([input.editionId, input.topicCode, input.message]))
    .digest("hex");
  return dbResult(
    await createAdminClient().rpc("reserve_tutor_question", {
      p_user_id: userId,
      p_request_id: input.requestId,
      p_question_hash: hash,
    }),
    z.boolean(),
  );
}
