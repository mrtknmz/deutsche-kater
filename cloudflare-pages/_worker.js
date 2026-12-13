const primary = "https://deutscher-kater.vercel.app";
const pagesHost = /^(?:[a-z0-9-]+\.)?deutscher-kater\.pages\.dev$/;
const hopHeaders = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];
function unavailable(status = 503) {
  return new Response(
    "Çalışma alanı şu anda yüklenemiyor. Biraz sonra yeniden deneyebilirsin.",
    {
      status,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
/** One fixed application backend; all Auth, RSC, API, audio and streaming paths pass through. */
const gateway = {
  async fetch(request, env) {
    const publicUrl = new URL(request.url);
    if (publicUrl.protocol !== "https:" || !pagesHost.test(publicUrl.hostname))
      return unavailable(400);
    if (!env.DK_PROXY_SHARED_SECRET || env.DK_PROXY_SHARED_SECRET.length < 32)
      return unavailable();
    let upstream;
    try {
      upstream = new URL(env.DK_UPSTREAM_ORIGIN || primary);
      if (
        upstream.protocol !== "https:" ||
        upstream.port ||
        upstream.username ||
        upstream.password ||
        upstream.pathname !== "/" ||
        upstream.search ||
        upstream.hash ||
        !(
          upstream.hostname === "deutscher-kater.vercel.app" ||
          /^deutscher-kater-[a-z0-9-]+\.vercel\.app$/.test(upstream.hostname)
        )
      )
        return unavailable();
    } catch {
      return unavailable();
    }
    const backendOrigin = upstream.origin;
    // Assign path/search separately: a path beginning // must never select a different host.
    upstream.pathname = publicUrl.pathname;
    upstream.search = publicUrl.search;
    const headers = new Headers(request.headers);
    for (const name of [
      ...hopHeaders,
      "host",
      "forwarded",
      "x-forwarded-host",
      "x-forwarded-proto",
      "x-dk-public-origin",
      "x-dk-proxy-token",
    ])
      headers.delete(name);
    headers.set("x-dk-public-origin", publicUrl.origin);
    headers.set("x-dk-proxy-token", env.DK_PROXY_SHARED_SECRET);
    try {
      const copied = new Request(upstream, request);
      const forwarded = new Request(copied, { headers, redirect: "manual" });
      const response = await fetch(forwarded, { cache: "no-store" });
      const outgoing = new Headers(response.headers);
      for (const name of [
        ...hopHeaders,
        "x-dk-public-origin",
        "x-dk-proxy-token",
      ])
        outgoing.delete(name);
      const location = outgoing.get("location");
      if (location) {
        const target = new URL(location, backendOrigin);
        if (target.origin === backendOrigin) {
          target.username = "";
          target.password = "";
          target.protocol = publicUrl.protocol;
          target.host = publicUrl.host;
          outgoing.set("location", target.href);
        }
      }
      // Current Supabase cookies are host-only. Preserve every cookie and its flags.
      const cookies =
        response.headers.getSetCookie?.() ??
        response.headers.getAll?.("Set-Cookie") ??
        [];
      if (cookies.length) {
        outgoing.delete("set-cookie");
        for (const cookie of cookies) {
          const pattern = new RegExp(
            "(;\\s*Domain=)\\.?" +
              upstream.hostname.replaceAll(".", "\\.") +
              "(?=;|$)",
            "i",
          );
          outgoing.append(
            "set-cookie",
            cookie.replace(pattern, "$1" + publicUrl.hostname),
          );
        }
      }
      outgoing.set("cache-control", "private, no-store");
      outgoing.append("vary", "Cookie");
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: outgoing,
      });
    } catch {
      return unavailable(502);
    }
  },
};
export default gateway;
