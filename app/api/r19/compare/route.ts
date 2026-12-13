import { requirePremium } from "@/lib/billing/access";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { rateLimit } from "@/lib/db/actions";
import {
  apiFailure,
  apiJson,
  parseBody,
  verifyOrigin,
  ApiError,
} from "@/lib/validation/http";
import { R19_EDITION_ID } from "@/lib/r19/source";
import {
  getComparisonCache,
  prepareComparison,
} from "@/lib/r19/comparison-learning";
const pairId = z.string().regex(/^[a-z-]{3,48}$/u);
const input = z
  .object({
    editionId: z.uuid(),
    pairId,
    requestId: z.uuid(),
    expectedRevision: z.number().int().nonnegative(),
  })
  .strict();
export const maxDuration = 180;
export async function GET(request: Request) {
  try {
    await getMember();
    return apiJson(
      await getComparisonCache(
        pairId.parse(new URL(request.url).searchParams.get("pair")),
      ),
    );
  } catch (e) {
    return apiFailure(e);
  }
}
export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    await requirePremium(await getMember());
    const body = await parseBody(request, input);
    if (body.editionId !== R19_EDITION_ID)
      throw new ApiError(
        409,
        "MATERIAL_CHANGED",
        "Ders güncellendi. Sayfayı yenileyebilirsin.",
      );
    await rateLimit("tutor");
    return apiJson(await prepareComparison(body, request.signal));
  } catch (e) {
    return apiFailure(e);
  }
}
