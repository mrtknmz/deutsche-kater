import { getMember } from "@/lib/auth/member";
import { preferenceSchema } from "@/lib/validation/inputs";
import {
  apiFailure,
  apiJson,
  dbResult,
  parseBody,
  verifyOrigin,
} from "@/lib/validation/http";
import { jsonValue } from "@/lib/db/types";
export async function POST(r: Request) {
  try {
    verifyOrigin(r);
    const { db } = await getMember();
    const input = await parseBody(r, preferenceSchema);
    return apiJson(
      dbResult(
        await db.rpc("update_my_study_preferences", { p_patch: input }),
        jsonValue,
      ),
    );
  } catch (e) {
    return apiFailure(e);
  }
}
