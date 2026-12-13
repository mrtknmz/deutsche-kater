import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isActive, requirePremium } from "@/lib/billing/access";
import type { MemberClient } from "@/lib/supabase/server";

const active = {
  plan: "monthly",
  status: "active",
  current_period_end: new Date(Date.now() + 86400000).toISOString(),
  cancel_at_period_end: false,
  paddle_customer_id: "ctm_example",
  paddle_subscription_id: "sub_example",
};
function member(data: unknown, error: unknown = null) {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data, error }),
  };
  const db = { from: vi.fn(() => query) };
  return { db: db as unknown as MemberClient, userId: "owner", query };
}
describe("requirePremium", () => {
  beforeEach(() => {
    vi.stubEnv("PREMIUM_ENFORCED", "true");
    vi.stubEnv("PADDLE_ENV", undefined);
  });
  afterEach(() => vi.unstubAllEnvs());
  it.each([undefined, "false", ""])(
    "skips storage and trial when enforcement is %s",
    async (flag) => {
      vi.stubEnv("PREMIUM_ENFORCED", flag);
      const identity = member(null);
      const reserve = vi.fn();
      await requirePremium(identity, reserve);
      expect(identity.db.from).not.toHaveBeenCalled();
      expect(reserve).not.toHaveBeenCalled();
    },
  );
  it("reads the caller and current environment, honoring scheduled cancellation until expiry", async () => {
    const identity = member({ ...active, cancel_at_period_end: true });
    const reserve = vi.fn();
    await requirePremium(identity, reserve);
    expect(identity.query.eq.mock.calls).toEqual([
      ["user_id", "owner"],
      ["environment", "sandbox"],
    ]);
    expect(reserve).not.toHaveBeenCalled();
    expect(
      isActive(
        { ...active, status: "active" },
        Date.parse(active.current_period_end),
      ),
    ).toBe(false);
  });
  it.each([
    null,
    ...["past_due", "canceled", "paused", "trialing"].map((status) => ({
      ...active,
      status,
    })),
    { ...active, current_period_end: null },
    { ...active, current_period_end: "invalid" },
    { ...active, current_period_end: "2020-01-01" },
  ])("denies unpaid or invalid access (%#)", async (data) => {
    await expect(requirePremium(member(data))).rejects.toMatchObject({
      status: 402,
      code: "PREMIUM_REQUIRED",
    });
  });
  it("only accepts an explicit tutor reservation and rejects the fourth question", async () => {
    const reserve = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true)
      .mockResolvedValue(false);
    for (let i = 0; i < 3; i++) await requirePremium(member(null), reserve);
    await expect(requirePremium(member(null), reserve)).rejects.toMatchObject({
      status: 402,
    });
  });
  it("does not spend a question on a database failure", async () => {
    const reserve = vi.fn();
    await expect(
      requirePremium(member(null, { code: "unavailable" }), reserve),
    ).rejects.toMatchObject({ status: 503 });
    expect(reserve).not.toHaveBeenCalled();
  });
});
