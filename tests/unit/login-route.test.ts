import { describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  createServer: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServer: harness.createServer,
}));

import { POST } from "@/app/api/auth/login/route";

describe("login route", () => {
  it("forwards the Supabase session cookies on a successful login", async () => {
    const memberQuery = {
      select: () => memberQuery,
      eq: () => memberQuery,
      maybeSingle: async () => ({
        data: { handle: "mert", is_active: true },
        error: null,
      }),
    };
    harness.createServer.mockImplementationOnce(async (onCookies) => {
      onCookies(
        [
          {
            name: "sb-app-auth-token",
            value: "base64-session",
            options: { httpOnly: true, path: "/", sameSite: "lax" },
          },
        ],
        { "Cache-Control": "private, no-store" },
      );
      return {
        auth: {
          signInWithPassword: async () => ({
            data: { user: { id: "member-id" } },
            error: null,
          }),
          signOut: vi.fn(),
        },
        from: () => memberQuery,
      };
    });

    const response = await POST(
      new Request("https://app.test/api/auth/login", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://app.test",
        },
        body: JSON.stringify({
          email: "mert@example.test",
          password: "correct-password",
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain(
      "sb-app-auth-token=base64-session",
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({ ok: true });
  });
});
