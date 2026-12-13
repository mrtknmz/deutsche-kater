import { getMember } from "@/lib/auth/member";
import { resolveR19Audio, r19AudioInput } from "@/lib/r19/audio";
import { issueAudioPlayback } from "@/lib/audio/storage";
import { rateLimit } from "@/lib/db/actions";
import {
  apiFailure,
  apiJson,
  parseBody,
  verifyOrigin,
} from "@/lib/validation/http";
export const runtime = "nodejs";
export const maxDuration = 150;
export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const { db } = await getMember();
    const input = await parseBody(request, r19AudioInput);
    await rateLimit("tutor", db);
    const source = await resolveR19Audio(db, input);
    return apiJson(await issueAudioPlayback(source, request.signal));
  } catch (error) {
    return apiFailure(error);
  }
}
