import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { rateLimit } from "@/lib/db/actions";
import {
  apiFailure,
  apiJson,
  parseBody,
  verifyOrigin,
} from "@/lib/validation/http";
import { getVocabularyMarks, setVocabularyMark } from "@/lib/wortliste/marks";
const input = z
  .object({
    hash: z.string().regex(/^[a-f0-9]{64}$/u),
    id: z.string().regex(/^g-[a-f0-9]{20}$/u),
    marked: z.boolean(),
    expectedRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
  })
  .strict();
export async function GET() {
  try {
    return apiJson(await getVocabularyMarks());
  } catch (error) {
    return apiFailure(error);
  }
}
export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const member = await getMember();
    const body = await parseBody(request, input);
    await rateLimit("submit", member.db);
    return apiJson(await setVocabularyMark(body, member));
  } catch (error) {
    return apiFailure(error);
  }
}
