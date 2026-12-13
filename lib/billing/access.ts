import "server-only";
import { z } from "zod";
import type { AuthenticatedMember } from "@/lib/auth/member";
import { ApiError } from "@/lib/validation/http";

export function enforced() {
  return process.env.PREMIUM_ENFORCED === "true";
}
export function paddleEnvironment() {
  const env = process.env.PADDLE_ENV || "sandbox";
  if (env !== "sandbox" && env !== "production")
    throw new Error("Invalid Paddle environment");
  return env;
}

export const subscriptionStatus = z.enum([
  "active",
  "canceled",
  "past_due",
  "paused",
  "trialing",
]);
const subscription = z.object({
  plan: z.enum(["monthly", "yearly"]),
  status: subscriptionStatus,
  current_period_end: z.string().nullable(),
  cancel_at_period_end: z.boolean(),
  paddle_customer_id: z.string(),
  paddle_subscription_id: z.string(),
});
export type Subscription = z.infer<typeof subscription>;
type Identity = Pick<AuthenticatedMember, "db" | "userId">;

export function isActive(
  row: Pick<Subscription, "status" | "current_period_end"> | null,
  now = Date.now(),
) {
  return (
    row?.status === "active" &&
    !!row.current_period_end &&
    Date.parse(row.current_period_end) > now
  );
}

export async function readSubscription({ db, userId }: Identity) {
  const { data, error } = await db
    .from("subscriptions")
    .select(
      "plan,status,current_period_end,cancel_at_period_end,paddle_customer_id,paddle_subscription_id",
    )
    .eq("user_id", userId)
    .eq("environment", paddleEnvironment())
    .maybeSingle();
  const row = subscription.nullable().safeParse(data);
  if (error || !row.success)
    throw new ApiError(
      503,
      "SUBSCRIPTION_UNAVAILABLE",
      "Abonelik bilgisi şu anda alınamıyor.",
    );
  return row.data;
}

export async function requirePremium(
  member: Identity,
  reserveQuestion?: () => Promise<boolean>,
) {
  if (!enforced() || isActive(await readSubscription(member))) return;
  if (reserveQuestion && (await reserveQuestion())) return;
  throw new ApiError(
    402,
    "PREMIUM_REQUIRED",
    reserveQuestion
      ? "Üç ücretsiz soru hakkını kullandın. Öğretmene yeni bir soru sormak için Premium’a geçebilirsin."
      : "Bu özellik için Premium üyelik gerekiyor.",
  );
}
