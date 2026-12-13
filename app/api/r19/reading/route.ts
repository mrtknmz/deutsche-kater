import { recordR19Reading } from "@/lib/r19/source";
import { getMember } from "@/lib/auth/member";
import { r19ReadingInput } from "@/lib/r19/types";
import { rateLimit } from "@/lib/db/actions";
import {
  apiFailure,
  apiJson,
  parseBody,
  verifyOrigin,
} from "@/lib/validation/http";
export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const input = await parseBody(request, r19ReadingInput);
    const { db } = await getMember();
    await rateLimit("submit", db);
    return apiJson(await recordR19Reading(input, db));
  } catch (error) {
    return apiFailure(error);
  }
}
