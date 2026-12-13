import { createHmac, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseEvent, transition, validSignature } from "@/lib/billing/webhook";
import { isActive } from "@/lib/billing/access";
import { premium } from "@/lib/billing/config";
import { POST } from "@/app/api/billing/webhook/route";
const db = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db }));

const key = randomBytes(32).toString("hex");
const now = Math.floor(Date.now() / 1000);
function signed(body: string, ts = now) {
  return (
    "ts=" +
    ts +
    ";h1=" +
    createHmac("sha256", key)
      .update(ts + ":" + body)
      .digest("hex")
  );
}
function event(
  type: string,
  index = 1,
  overrides: Record<string, unknown> = {},
) {
  return {
    event_type: "subscription." + type,
    event_id: "event-" + index,
    occurred_at: new Date((now + index) * 1000).toISOString(),
    data: {
      id: "sub_example",
      customer_id: "ctm_example",
      status: "active",
      items: [{ price: { id: "pri_month" }, quantity: 1 }],
      current_billing_period: {
        ends_at: new Date((now + 86400) * 1000).toISOString(),
      },
      ...(type === "created" ? { transaction_id: "txn_example" } : {}),
      ...overrides,
    },
  };
}
function change(
  type: string,
  index = 1,
  overrides: Record<string, unknown> = {},
) {
  return parseEvent(event(type, index, overrides))!;
}
function post(
  body: string,
  header = signed(body, Math.floor(Date.now() / 1000)),
) {
  return POST(
    new Request("https://app.test/api/billing/webhook", {
      method: "POST",
      body,
      headers: { "Paddle-Signature": header },
    }),
  );
}

beforeEach(() => {
  vi.stubEnv("PADDLE_WEBHOOK_SECRET", key);
  vi.stubEnv("NEXT_PUBLIC_PADDLE_PRICE_MONTHLY", "pri_month");
  vi.stubEnv("NEXT_PUBLIC_PADDLE_PRICE_YEARLY", "pri_year");
  vi.stubEnv("PADDLE_ENV", "sandbox");
  db.from.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("Paddle signature", () => {
  const body = '{"test": "ü"}';
  const raw = Buffer.from(body);
  it("checks raw UTF-8 bytes and supports multiple h1 values", () => {
    expect(validSignature(raw, signed(body), key, now)).toBe(true);
    expect(
      validSignature(
        raw,
        signed(body).replace(";", ";h1=" + "a".repeat(64) + ";"),
        key,
        now,
      ),
    ).toBe(true);
    expect(
      validSignature(
        Buffer.from(body.replace(" ", "")),
        signed(body),
        key,
        now,
      ),
    ).toBe(false);
    expect(
      validSignature(raw, signed(body), randomBytes(32).toString("hex"), now),
    ).toBe(false);
  });
  it.each([
    null,
    "",
    "h1=invalid",
    signed(body, now - 6),
    signed(body, now + 6),
    signed(body) + ";ts=" + now,
  ])("rejects invalid or stale signatures (%#)", (signature) => {
    expect(validSignature(raw, signature, key, now)).toBe(false);
  });
  it("bounds the body even without a content-length header", async () => {
    expect((await post("x".repeat(512 * 1024 + 1))).status).toBe(413);
  });
  it("rejects before parsing or writing and ignores signed unrelated events", async () => {
    expect((await post("invalid", "")).status).toBe(401);
    expect(
      (await post(JSON.stringify({ event_type: "transaction.updated" })))
        .status,
    ).toBe(200);
    vi.stubEnv("PADDLE_WEBHOOK_SECRET", undefined);
    expect((await post(body)).status).toBe(503);
    expect(db.from).not.toHaveBeenCalled();
  });
});

describe("Paddle subscription events", () => {
  it("grants access, preserves spent minutes on updates, replenishes on renewal and stops when canceled", () => {
    const first = transition(change("created"), null)!;
    expect(first.plan).toBe("monthly");
    expect(isActive(first)).toBe(true);
    const edited = transition(
      change("updated", 2, { scheduled_change: { action: "cancel" } }),
      { ...first, voice_minutes_remaining: 4 },
    )!;
    expect(edited.cancel_at_period_end).toBe(true);
    expect(edited.voice_minutes_remaining).toBe(4);
    const renewal = transition(
      change("updated", 3, {
        items: [{ price: { id: "pri_year" }, quantity: 1 }],
        current_billing_period: {
          ends_at: new Date((now + 31536000) * 1000).toISOString(),
        },
      }),
      edited,
    )!;
    expect(renewal.plan).toBe("yearly");
    expect(renewal.voice_minutes_remaining).toBe(premium.voiceMinutesPerMonth);
    const canceled = transition(
      change("canceled", 4, { current_billing_period: null }),
      renewal,
    )!;
    expect(isActive(canceled)).toBe(false);
    expect(transition(change("updated", 5), canceled)).toBeNull();
  });
  it("blocks overdue accounts, ignores stale and duplicate updates, permits recovery", () => {
    const active = transition(change("created"), null)!;
    const overdue = transition(change("past_due", 4), active)!;
    expect(isActive(overdue)).toBe(false);
    expect(transition(change("past_due", 4), overdue)).toBeNull();
    expect(transition(change("updated", 2), overdue)).toBeNull();
    expect(isActive(transition(change("updated", 5), overdue))).toBe(true);
  });
  it("refuses unknown prices and customer substitution", () => {
    const active = transition(change("created"), null)!;
    expect(() =>
      transition(change("updated", 2, { customer_id: "ctm_other" }), active),
    ).toThrow();
    expect(() =>
      transition(
        change("created", 1, {
          items: [{ price: { id: "pri_unknown" }, quantity: 1 }],
        }),
        null,
      ),
    ).toThrow();
  });
  it("ignores an unbound signed checkout and never trusts client custom_data", async () => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    };
    db.from.mockReturnValue(chain);
    const body = JSON.stringify(
      event("created", 1, { custom_data: { user_id: "other" } }),
    );
    expect((await post(body)).status).toBe(200);
    expect(db.from.mock.calls).toEqual([["paddle_checkouts"]]);
    expect(chain.eq).toHaveBeenCalledWith("transaction_id", "txn_example");
  });
  it("binds the owner server-side and rechecks concurrent insert conflicts", async () => {
    const first = transition(change("created"), null)!;
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      insert: vi.fn().mockReturnThis(),
      maybeSingle: vi
        .fn()
        .mockResolvedValueOnce({
          data: {
            user_id: "owner",
            price_id: "pri_month",
            customer_id: "ctm_example",
          },
        })
        .mockResolvedValueOnce({ data: null })
        .mockResolvedValueOnce({ error: { code: "23505" } })
        .mockResolvedValueOnce({ data: first }),
    };
    db.from.mockReturnValue(chain);
    const body = JSON.stringify(
      event("created", 1, { custom_data: { user_id: "other" } }),
    );
    expect((await post(body)).status).toBe(200);
    expect(chain.insert).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        user_id: "owner",
        environment: "sandbox",
        status: "active",
      }),
    );
  });
  it("asks Paddle to retry an update arriving before its binding", async () => {
    db.from.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: async () => ({ data: null }),
    });
    expect((await post(JSON.stringify(event("updated")))).status).toBe(503);
  });
});
