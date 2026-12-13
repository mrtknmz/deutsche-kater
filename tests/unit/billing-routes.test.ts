import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as checkout } from "@/app/api/billing/checkout/route";
import { POST as portal } from "@/app/api/billing/portal/route";
import { POST as translate } from "@/app/api/translate/route";
import { POST as grade } from "@/app/api/simulations/grade/route";
import { POST as produce } from "@/app/api/learn/production/route";

const mocks = vi.hoisted(() => ({
  getMember: vi.fn(),
  insert: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock("@/lib/auth/member", () => ({ getMember: mocks.getMember }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => ({ insert: mocks.insert }) }),
}));
vi.mock("@/lib/db/actions", () => ({ rateLimit: vi.fn() }));
const owner = {
  id: crypto.randomUUID(),
  email: "member@example.invalid",
  email_confirmed_at: new Date().toISOString(),
};
const subscription = {
  paddle_customer_id: "ctm_member",
  paddle_subscription_id: "sub_member",
  status: "active",
  plan: "monthly",
  current_period_end: new Date(Date.now() + 86400000).toISOString(),
  cancel_at_period_end: false,
};
function member(row: typeof subscription | null) {
  const builder = {
    select: () => builder,
    eq: () => builder,
    maybeSingle: async () => ({ data: row, error: null }),
  };
  mocks.getMember.mockResolvedValue({
    userId: owner.id,
    db: {
      from: () => builder,
      auth: { getUser: async () => ({ data: { user: owner } }) },
    },
  });
}
function request(body: object, origin = "https://app.test") {
  return new Request("https://app.test/api/billing", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
function reply(data: unknown) {
  return Response.json({ data });
}
describe("Member billing routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("PREMIUM_ENFORCED", "true");
    vi.stubEnv("PADDLE_ENV", "sandbox");
    vi.stubEnv("NEXT_PUBLIC_PADDLE_PRICE_MONTHLY", "pri_month");
    vi.stubEnv("NEXT_PUBLIC_PADDLE_PRICE_YEARLY", "pri_year");
    vi.stubEnv(
      "NEXT_PUBLIC_PADDLE_CLIENT_TOKEN",
      "test_" + randomBytes(16).toString("hex"),
    );
    for (const name of [
      "PADDLE_API_KEY",
      "PADDLE_WEBHOOK_SECRET",
      "SUPABASE_SERVICE_ROLE_KEY",
    ])
      vi.stubEnv(name, randomBytes(32).toString("hex"));
    vi.stubGlobal("fetch", mocks.fetch);
    member(null);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it("denies direct requests to live and retired AI operations", async () => {
    for (const post of [translate, grade, produce])
      expect((await post(request({}))).status).toBe(402);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("rejects cross-origin requests and client-selected billing identities", async () => {
    expect((await portal(request({}, "https://other.test"))).status).toBe(403);
    expect(
      (await checkout(request({ plan: "monthly", userId: "other" }))).status,
    ).toBe(400);
    expect((await portal(request({ customerId: "ctm_other" }))).status).toBe(
      404,
    );
    member(subscription);
    expect((await checkout(request({ plan: "monthly" }))).status).toBe(409);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("creates a sandbox transaction bound to a verified member and configured price", async () => {
    mocks.fetch
      .mockResolvedValueOnce(reply([{ id: "ctm_member", email: owner.email }]))
      .mockResolvedValueOnce(reply({ id: "txn_member" }));
    mocks.insert.mockResolvedValue({ error: null });
    const response = await checkout(request({ plan: "yearly" }));
    expect(await response.json()).toEqual({ transactionId: "txn_member" });
    const [url, init] = mocks.fetch.mock.calls[1]!;
    expect(url).toBe("https://sandbox-api.paddle.com/transactions");
    expect(JSON.parse(init.body)).toMatchObject({
      customer_id: "ctm_member",
      items: [{ price_id: "pri_year", quantity: 1 }],
    });
    expect(mocks.insert).toHaveBeenCalledWith({
      transaction_id: "txn_member",
      user_id: owner.id,
      environment: "sandbox",
      price_id: "pri_year",
      customer_id: "ctm_member",
    });
  });
  it("creates an uncached portal URL only for the stored Paddle customer", async () => {
    member(subscription);
    const url = "https://sandbox-customer-portal.paddle.com/account";
    mocks.fetch.mockResolvedValueOnce(
      reply({ urls: { general: { overview: url } } }),
    );
    const response = await portal(request({ customerId: "ctm_other" }));
    expect(mocks.fetch.mock.calls[0]![0]).toBe(
      "https://sandbox-api.paddle.com/customers/ctm_member/portal-sessions",
    );
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ url });
  });
});
