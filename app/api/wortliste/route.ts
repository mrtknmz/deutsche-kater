import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import {
  apiFailure,
  apiJson,
  parseBody,
  verifyOrigin,
} from "@/lib/validation/http";
import {
  prepareVocabularyCard,
  readVocabularyCard,
} from "@/lib/wortliste/cards";
const id = z.string().regex(/^g-[a-f0-9]{20}$/u);
const input = z
  .object({ id, hash: z.string().regex(/^[a-f0-9]{64}$/u) })
  .strict();
export const maxDuration = 180;
export async function GET(request: Request) {
  try {
    await getMember();
    return apiJson({
      card: await readVocabularyCard(
        id.parse(new URL(request.url).searchParams.get("id")),
      ),
    });
  } catch (error) {
    return apiFailure(error);
  }
}
export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    await getMember();
    const body = await parseBody(request, input);
    return apiJson({
      card: await prepareVocabularyCard(body.id, body.hash, request.signal),
    });
  } catch (error) {
    return apiFailure(error);
  }
}
