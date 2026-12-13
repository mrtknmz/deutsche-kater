import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import {
  enforced,
  paddleEnvironment,
  readSubscription,
} from "@/lib/billing/access";
import { billingUnavailable, startCheckout } from "@/lib/billing/paddle";
import { rateLimit } from "@/lib/db/actions";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  ApiError,
  apiFailure,
  apiJson,
  parseBody,
  verifyOrigin,
} from "@/lib/validation/http";

export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const member = await getMember();
    const { plan } = await parseBody(
      request,
      z.object({ plan: z.enum(["monthly", "yearly"]) }).strict(),
    );
    if (!enforced()) throw billingUnavailable();
    await rateLimit("tutor", member.db);
    const subscription = await readSubscription(member);
    if (subscription && subscription.status !== "canceled")
      throw new ApiError(
        409,
        "ALREADY_SUBSCRIBED",
        "Mevcut aboneliğini Ayarlar’dan yönetebilirsin.",
      );
    const {
      data: { user },
      error,
    } = await member.db.auth.getUser();
    if (
      error ||
      user?.id !== member.userId ||
      !user.email ||
      !user.email_confirmed_at
    )
      throw new ApiError(
        403,
        "EMAIL_REQUIRED",
        "Ödeme için doğrulanmış bir e-posta adresi gerekiyor.",
      );
    const checkout = await startCheckout(user.email, plan);
    const saved = await createAdminClient()
      .from("paddle_checkouts")
      .insert({
        ...checkout,
        user_id: member.userId,
        environment: paddleEnvironment(),
      });
    if (saved.error) throw billingUnavailable();
    return apiJson({ transactionId: checkout.transaction_id });
  } catch (error) {
    return apiFailure(error);
  }
}
