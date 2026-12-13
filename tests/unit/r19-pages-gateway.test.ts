import { afterEach, describe, expect, it, vi } from "vitest";
import gateway from "../../cloudflare-pages/_worker.js";
import { publicRequestOrigin } from "@/lib/validation/public-origin";
import { verifyOrigin } from "@/lib/validation/http";
const secret = "synthetic-proxy-secret-1234567890-abcdefghijkl";
const pages = "https://deutscher-kater.pages.dev",
  backend = "https://deutscher-kater.vercel.app";
describe("full application Pages gateway", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  it("forwards the exact body, cookies, source path and streaming response without following redirects", async () => {
    const body = JSON.stringify({ message: "Dativ’i açıklar mısın?" });
    const headers = new Headers({
      "content-type": "application/x-ndjson",
      vary: "RSC, Next-Router-State-Tree",
    });
    headers.append(
      "set-cookie",
      "sb-a=one; Path=/; HttpOnly; Secure; SameSite=Lax",
    );
    headers.append(
      "set-cookie",
      "sb-b=two; Path=/; HttpOnly; Secure; SameSite=Lax",
    );
    const text =
      '{"type":"text","text":"Çekimli fiil ikinci konumdadır."}\n{"type":"done"}\n';
    const fetch = vi.fn(async (request: Request) => {
      expect(request.url).toBe(backend + "/api/tutor?turn=1");
      expect(request.method).toBe("POST");
      expect(request.redirect).toBe("manual");
      expect(await request.text()).toBe(body);
      expect(request.headers.get("cookie")).toBe("sb-session=owner-A");
      expect(request.headers.get("origin")).toBe(pages);
      expect(request.headers.get("x-dk-public-origin")).toBe(pages);
      expect(request.headers.get("x-dk-proxy-token")).toBe(secret);
      expect(request.headers.get("x-forwarded-host")).toBeNull();
      return new Response(text, { headers });
    });
    vi.stubGlobal("fetch", fetch);
    const response = await gateway.fetch(
      new Request(pages + "/api/tutor?turn=1", {
        method: "POST",
        headers: {
          cookie: "sb-session=owner-A",
          origin: pages,
          "x-dk-proxy-token": "attacker",
          "x-dk-public-origin": "https://attacker.test",
          "x-forwarded-host": "attacker.test",
        },
        body,
      }),
      { DK_PROXY_SHARED_SECRET: secret },
    );
    expect(await response.text()).toBe(text);
    expect(response.headers.getSetCookie()).toHaveLength(2);
    expect(response.headers.get("vary")).toContain("Next-Router-State-Tree");
    expect(response.headers.get("vary")).toContain("Cookie");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("x-dk-proxy-token")).toBeNull();
  });
  it("keeps internal login redirects on the public host and preserves cookie attributes", async () => {
    const headers = new Headers({ location: backend + "/login?denied=1" });
    headers.append(
      "set-cookie",
      "sb-refresh=abc; Domain=deutscher-kater.vercel.app; Path=/; Secure; HttpOnly; SameSite=Lax",
    );
    headers.append("set-cookie", "sb-other=xyz; Path=/; Secure; HttpOnly");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 307, headers })),
    );
    const response = await gateway.fetch(new Request(pages + "/curriculum"), {
      DK_PROXY_SHARED_SECRET: secret,
    });
    expect(response.headers.get("location")).toBe(pages + "/login?denied=1");
    expect(response.headers.getSetCookie()).toHaveLength(2);
    expect(response.headers.getSetCookie()[0]).toContain(
      "Domain=deutscher-kater.pages.dev",
    );
    expect(response.headers.getSetCookie()[0]).toContain("HttpOnly");
  });
  it("never uses a request path or header as a different upstream host", async () => {
    const fetch = vi.fn(async (request: Request) => {
      expect(new URL(request.url).origin).toBe(backend);
      return new Response("ok");
    });
    vi.stubGlobal("fetch", fetch);
    await gateway.fetch(
      new Request(pages + "//attacker.test/path?target=https://attacker.test"),
      { DK_PROXY_SHARED_SECRET: secret },
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("fails closed with missing credentials, an unrelated public host or an unapproved backend", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect((await gateway.fetch(new Request(pages), {})).status).toBe(503);
    expect(
      (
        await gateway.fetch(new Request(pages), {
          DK_PROXY_SHARED_SECRET: secret,
          DK_UPSTREAM_ORIGIN: "https://attacker.test",
        })
      ).status,
    ).toBe(503);
    expect(
      (
        await gateway.fetch(new Request("https://attacker.test"), {
          DK_PROXY_SHARED_SECRET: secret,
        })
      ).status,
    ).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("does not leak an upstream error or credentials in a failure response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error(secret);
      }),
    );
    const response = await gateway.fetch(new Request(pages), {
      DK_PROXY_SHARED_SECRET: secret,
    });
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain(secret);
  });
});
describe("trusted public origin", () => {
  afterEach(() => vi.unstubAllEnvs());
  function request(origin: string, token?: string, claimed = pages) {
    return new Request(backend + "/api/r19/reading", {
      headers: {
        host: "deutscher-kater.vercel.app",
        origin,
        "x-forwarded-host": "attacker.test",
        ...(token
          ? { "x-dk-proxy-token": token, "x-dk-public-origin": claimed }
          : {}),
      },
    });
  }
  it("accepts the Pages origin only with the exact server secret and allowed host", () => {
    vi.stubEnv("DK_PROXY_SHARED_SECRET", secret);
    const valid = request(pages, secret);
    expect(publicRequestOrigin(valid)).toBe(pages);
    expect(() => verifyOrigin(valid)).not.toThrow();
    const branch = "https://r19.deutscher-kater.pages.dev";
    expect(() => verifyOrigin(request(branch, secret, branch))).not.toThrow();
  });
  it("rejects forged forwarding headers while keeping direct Vercel requests valid", () => {
    vi.stubEnv("DK_PROXY_SHARED_SECRET", secret);
    for (const value of [
      request(pages),
      request(pages, "wrong"),
      request("https://attacker.test", secret, "https://attacker.test"),
      request(pages, secret, pages + "/path"),
    ])
      expect(() => verifyOrigin(value)).toThrow();
    expect(() => verifyOrigin(request(backend))).not.toThrow();
  });
});
