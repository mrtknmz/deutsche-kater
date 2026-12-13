import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { subscriptionStatus, paddleEnvironment } from "./access";
import { premium } from "./config";
import {
  customerId,
  priceIds,
  transactionId,
  billingUnavailable,
} from "./paddle";
import { createAdminClient } from "@/lib/supabase/admin";

export function validSignature(
  raw: Uint8Array,
  signature: string | null,
  secret: string,
  now = Math.floor(Date.now() / 1000),
) {
  if (!secret || !signature) return false;
  const fields = signature.split(";").map((part) => part.trim());
  const timestamps = fields.filter((p) => p.startsWith("ts="));
  const ts = timestamps[0]?.slice(3);
  if (
    timestamps.length !== 1 ||
    !ts ||
    !/^\d+$/.test(ts) ||
    Math.abs(now - Number(ts)) > 5
  )
    return false;
  const expected = createHmac("sha256", secret)
    .update(ts + ":")
    .update(raw)
    .digest();
  return fields.some(
    (field) =>
      /^h1=[a-f0-9]{64}$/i.test(field) &&
      timingSafeEqual(expected, Buffer.from(field.slice(3), "hex")),
  );
}

const timestamp = z.iso.datetime({ offset: true });
const types = [
  "subscription.created",
  "subscription.updated",
  "subscription.canceled",
  "subscription.past_due",
  "subscription.activated",
  "subscription.paused",
  "subscription.resumed",
  "subscription.trialing",
] as const;
const eventSchema = z.object({
  event_id: z.string().min(1),
  event_type: z.enum(types),
  occurred_at: timestamp,
  data: z.object({
    id: z.string().regex(/^sub_[a-z0-9]+$/),
    customer_id: customerId,
    status: subscriptionStatus,
    transaction_id: transactionId.nullish(),
    items: z
      .array(
        z.object({
          price: z.object({ id: z.string() }),
          quantity: z.literal(1),
        }),
      )
      .length(1),
    current_billing_period: z.object({ ends_at: timestamp }).nullable(),
    scheduled_change: z.object({ action: z.string() }).nullish(),
  }),
});
type Event = z.infer<typeof eventSchema>;
export function parseEvent(payload: unknown) {
  const { event_type } = z.object({ event_type: z.string() }).parse(payload);
  if (!types.some((type) => type === event_type)) return null;
  return eventSchema.parse(payload);
}

type Previous = {
  paddle_subscription_id: string;
  paddle_customer_id: string;
  status: string;
  last_event_at: string;
  last_event_id: string;
  current_period_end: string | null;
  voice_minutes_remaining: number;
};
export function transition(event: Event, previous: Previous | null) {
  const { data, event_type: type } = event;
  const prices = priceIds();
  if (!prices) throw billingUnavailable();
  const plan =
    data.items[0]?.price.id === prices.monthly
      ? "monthly"
      : data.items[0]?.price.id === prices.yearly
        ? "yearly"
        : null;
  if (previous) {
    if (
      previous.last_event_id === event.event_id ||
      Date.parse(previous.last_event_at) > Date.parse(event.occurred_at)
    )
      return null;
    if (previous.paddle_subscription_id !== data.id) {
      if (type !== "subscription.created" || previous.status !== "canceled")
        throw billingUnavailable();
    } else {
      if (previous.paddle_customer_id !== data.customer_id)
        throw billingUnavailable();
      if (previous.status === "canceled") return null;
    }
  }
  const status =
    type === "subscription.canceled"
      ? "canceled"
      : type === "subscription.past_due"
        ? "past_due"
        : type === "subscription.paused"
          ? "paused"
          : data.status;
  const end = data.current_billing_period?.ends_at ?? null;
  if (!plan || (status === "active" && !end)) throw billingUnavailable();
  const renewed =
    !previous ||
    previous.paddle_subscription_id !== data.id ||
    !previous.current_period_end ||
    (end && Date.parse(end) > Date.parse(previous.current_period_end));
  return {
    paddle_subscription_id: data.id,
    paddle_customer_id: data.customer_id,
    plan,
    status,
    current_period_end: end,
    cancel_at_period_end: data.scheduled_change?.action === "cancel",
    voice_minutes_remaining:
      status === "canceled"
        ? 0
        : renewed
          ? premium.voiceMinutesPerMonth
          : previous.voice_minutes_remaining,
    last_event_at: event.occurred_at,
    last_event_id: event.event_id,
    updated_at: new Date().toISOString(),
  };
}

export async function applyEvent(event: Event) {
  const db = createAdminClient();
  const environment = paddleEnvironment();
  const { data } = event;
  // Never trust user IDs or emails supplied by checkout custom_data.
  let userId: string;
  if (event.event_type === "subscription.created") {
    const transaction = transactionId.parse(data.transaction_id);
    const binding = await db
      .from("paddle_checkouts")
      .select("user_id,customer_id,price_id")
      .eq("environment", environment)
      .eq("transaction_id", transaction)
      .maybeSingle();
    if (binding.error) throw billingUnavailable();
    if (!binding.data) return; // Not one of this app's transactions.
    if (
      binding.data.customer_id !== data.customer_id ||
      binding.data.price_id !== data.items[0]?.price.id
    )
      throw billingUnavailable();
    userId = binding.data.user_id;
  } else {
    const binding = await db
      .from("subscriptions")
      .select("user_id")
      .eq("environment", environment)
      .eq("paddle_subscription_id", data.id)
      .maybeSingle();
    // Paddle may deliver an update before created. Request a retry.
    if (binding.error || !binding.data) throw billingUnavailable();
    userId = binding.data.user_id;
  }
  // Compare-and-swap across concurrent deliveries. Re-evaluate stale snapshots.
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: previous, error } = await db
      .from("subscriptions")
      .select(
        "paddle_subscription_id,paddle_customer_id,status,last_event_at,last_event_id,current_period_end,voice_minutes_remaining",
      )
      .eq("user_id", userId)
      .eq("environment", environment)
      .maybeSingle();
    if (error) throw billingUnavailable();
    const change = transition(event, previous);
    if (!change) return;
    const write = previous
      ? db
          .from("subscriptions")
          .update(change)
          .eq("user_id", userId)
          .eq("environment", environment)
          .eq("last_event_id", previous.last_event_id)
      : db
          .from("subscriptions")
          .insert({ ...change, user_id: userId, environment });
    const result = await write.select("user_id").maybeSingle();
    if (!result.error && result.data) return;
    if (result.error && result.error.code !== "23505")
      throw billingUnavailable();
  }
  throw billingUnavailable();
}
