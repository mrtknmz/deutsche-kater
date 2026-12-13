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
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    options: SupabaseOptions,
  ) => ({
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
});
