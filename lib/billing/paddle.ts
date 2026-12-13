import "server-only";
import { z } from "zod";
import { ApiError } from "@/lib/validation/http";
import { paddleEnvironment } from "./access";
import type { Plan } from "./config";

export const customerId = z.string().regex(/^ctm_[a-z0-9]+$/);
export const transactionId = z.string().regex(/^txn_[a-z0-9]+$/);
export function priceIds() {
  const monthly = process.env.NEXT_PUBLIC_PADDLE_PRICE_MONTHLY;
  const yearly = process.env.NEXT_PUBLIC_PADDLE_PRICE_YEARLY;
  if (
    !monthly ||
    !yearly ||
    monthly === yearly ||
    ![monthly, yearly].every((id) => /^pri_[a-z0-9]+$/.test(id))
  )
    return null;
  return { monthly, yearly };
}
export function checkoutReady() {
  return !!(
    priceIds() &&
    process.env.PADDLE_API_KEY &&
    process.env.PADDLE_WEBHOOK_SECRET &&
    process.env.SUPABASE_SERVICE_ROLE_KEY &&
    process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN?.startsWith(
      paddleEnvironment() === "sandbox" ? "test_" : "live_",
    )
  );
}
export function billingUnavailable() {
  return new ApiError(
    503,
    "BILLING_UNAVAILABLE",
    "Ödeme hizmetine şu anda ulaşılamıyor. Biraz sonra yeniden deneyebilirsin.",
  );
}

async function paddle<T>(path: string, schema: z.ZodType<T>, body?: object) {
  const key = process.env.PADDLE_API_KEY;
  if (!key) throw billingUnavailable();
  const origin =
    paddleEnvironment() === "sandbox"
      ? "https://sandbox-api.paddle.com"
      : "https://api.paddle.com";
  try {
    const response = await fetch(origin + path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
        "Paddle-Version": "1",
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw billingUnavailable();
    return z.object({ data: schema }).parse(await response.json()).data as T;
  } catch {
    throw billingUnavailable();
  }
}

export async function startCheckout(email: string, plan: Plan) {
  const price = priceIds()?.[plan];
  if (!price || !checkoutReady()) throw billingUnavailable();
  const customer = z.object({ id: customerId, email: z.string() });
  const matches = await paddle(
    "/customers?email=" + encodeURIComponent(email),
    z.array(customer).max(1),
  );
  const owner = matches[0] ?? (await paddle("/customers", customer, { email }));
  if (owner.email.toLowerCase() !== email.toLowerCase())
    throw billingUnavailable();
  const transaction = await paddle(
    "/transactions",
    z.object({ id: transactionId }),
    {
      items: [{ price_id: price, quantity: 1 }],
      customer_id: owner.id,
      collection_mode: "automatic",
    },
  );
  return {
    transaction_id: transaction.id,
    customer_id: owner.id,
    price_id: price,
  };
}

export async function portalUrl(id: string) {
  const session = await paddle(
    "/customers/" + customerId.parse(id) + "/portal-sessions",
    z.object({ urls: z.object({ general: z.object({ overview: z.url() }) }) }),
    {},
  );
  const url = new URL(session.urls.general.overview);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".paddle.com"))
    throw billingUnavailable();
  return url.href;
}
