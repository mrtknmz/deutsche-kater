import { getMember } from "@/lib/auth/member";
import { readSubscription } from "@/lib/billing/access";
import { portalUrl } from "@/lib/billing/paddle";
import { rateLimit } from "@/lib/db/actions";
import {
  ApiError,
  apiFailure,
  apiJson,
  verifyOrigin,
} from "@/lib/validation/http";

export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const member = await getMember();
    await rateLimit("tutor", member.db);
    const row = await readSubscription(member);
    if (!row)
      throw new ApiError(404, "NO_SUBSCRIPTION", "Abonelik bulunamadı.");
    return apiJson({ url: await portalUrl(row.paddle_customer_id) });
  } catch (error) {
    return apiFailure(error);
  }
}
