import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type CookieToSet = {
  name: string;
  value: string;
  options: Record<string, unknown>;
};
type SupabaseOptions = {
  cookies: {
    setAll: (cookies: CookieToSet[], headers: Record<string, string>) => void;
  };
};

const harness = vi.hoisted(() => ({
  claims: { sub: "11111111-1111-4111-8111-111111111111" } as Record<
    string,
    string
  > | null,
  refresh: false,
  active: false,
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    options: SupabaseOptions,
  ) => ({
    from: () => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      async maybeSingle() {
        return {
          error: null,
          data: harness.active
            ? {
                status: "active",
                plan: "yearly",
                current_period_end: new Date(
                  Date.now() + 86400000,
                ).toISOString(),
                cancel_at_period_end: false,
                paddle_subscription_id: "sub_example",
                paddle_customer_id: "ctm_example",
              }
            : null,
        };
      },
    }),
    auth: {
      getClaims: async () => {
        if (harness.refresh) {
          options.cookies.setAll(
            [
              {
                name: "sb-app-auth-token",
                value: "rotated",
                options: { httpOnly: true, path: "/" },
              },
            ],
            {
              "Cache-Control":
                "private, no-cache, no-store, must-revalidate, max-age=0",
              Expires: "0",
              Pragma: "no-cache",
            },
          );
        }
        return { data: { claims: harness.claims }, error: null };
      },
    },
  }),
}));

import { proxy } from "@/proxy";

function request(path = "/today") {
  return new NextRequest(`https://app.test${path}`, {
    headers: { cookie: "sb-app-auth-token=stale" },
  });
}

describe("Supabase SSR proxy cookie forwarding", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "publishable-test-key";
    harness.claims = { sub: "11111111-1111-4111-8111-111111111111" };
    harness.refresh = true;
    harness.active = false;
  });

  it("forwards the rotated request cookie and cache headers to the server render", async () => {
    const response = await proxy(request());

    expect(response.cookies.get("sb-app-auth-token")?.value).toBe("rotated");
    expect(response.headers.get("x-middleware-request-cookie")).toContain(
      "sb-app-auth-token=rotated",
    );
    expect(response.headers.get("x-middleware-request-x-nonce")).toMatch(/.+/);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("expires")).toBe("0");
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("content-security-policy")).toContain("nonce-");
  });

  it("keeps rotated cookies when auth failure replaces the response with a redirect", async () => {
    harness.claims = null;

    const response = await proxy(request());

    expect(response.status).toBe(307);
    const destination = new URL(response.headers.get("location") ?? "");
    expect(destination.origin + destination.pathname).toBe(
      "https://app.test/login",
    );
    expect(destination.searchParams.get("next")).toBe("/today");
    expect(response.cookies.get("sb-app-auth-token")?.value).toBe("rotated");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("expires")).toBe("0");
    expect(response.headers.get("pragma")).toBe("no-cache");
  });

  it("allows the cron route through so its bearer-secret guard can run", async () => {
    harness.claims = null;

    const response = await proxy(request("/api/cron/supabase-activity"));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain("nonce-");
  });

  it("exempts only the signed webhook from billing authentication", async () => {
    harness.claims = null;
    expect((await proxy(request("/api/billing/webhook"))).status).toBe(200);
    for (const route of ["checkout", "portal", "webhook/other"]) {
      expect((await proxy(request("/api/billing/" + route))).status).toBe(401);
    }
  });
  it("protects exam and voice paths while preserving free routes and refreshed cookies", async () => {
    vi.stubEnv("PREMIUM_ENFORCED", "true");
    try {
      for (const path of [
        "/goethe",
        "/goethe/simulations/42",
        "/fsp/cases/42",
        "/voice",
        "/voice-practice",
      ]) {
        const response = await proxy(request(path));
        expect(response.headers.get("location")).toBe(
          "https://app.test/premium",
        );
        expect(response.cookies.get("sb-app-auth-token")?.value).toBe(
          "rotated",
        );
      }
      for (const path of [
        "/premium",
        "/practice",
        "/learn/R19-T-001",
        "/wortliste",
      ])
        expect((await proxy(request(path))).status).toBe(200);
      harness.active = true;
      expect((await proxy(request("/fsp"))).status).toBe(200);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
