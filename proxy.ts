import { enforced, requirePremium } from "@/lib/billing/access";
import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { publicSupabaseConfig } from "@/lib/supabase/env";
import { lessonR2Origin } from "@/lib/audio/r2-config";
import { studyReturnPath } from "@/lib/auth/return-path";
import { publicRequestOrigin } from "@/lib/validation/public-origin";

function copyAuthCookies(from: NextResponse, to: NextResponse) {
  for (const cookie of from.cookies.getAll()) to.cookies.set(cookie);
  for (const header of ["cache-control", "expires", "pragma"]) {
    const value = from.headers.get(header);
    if (value) to.headers.set(header, value);
  }
  return to;
}

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path === "/api/billing/webhook") return NextResponse.next();
  const checkout = path === "/premium" && enforced();
  const nonce = btoa(crypto.randomUUID());
  const config = publicSupabaseConfig();
  const supabaseOrigin = config ? new URL(config.url).origin : "";
  const recordingOrigin = lessonR2Origin();
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' ${process.env.NODE_ENV === "development" ? "'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${checkout ? " https://*.paddle.com" : ""}`,
    `frame-src 'self'${checkout ? " https://*.paddle.com" : ""}`,
    "font-src 'self'",
    `connect-src 'self' ${supabaseOrigin}${checkout ? " https://*.paddle.com" : ""}`,
    `media-src 'self' blob: ${supabaseOrigin}${recordingOrigin ? ` ${recordingOrigin}` : ""}`,
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  // Keep the request object itself as the forwarded request. RequestCookies.set
  // updates its Cookie header, which is what the next server component/action
  // must receive after a Supabase token refresh.
  request.headers.set("x-nonce", nonce);
  let response = NextResponse.next({ request });
  const loginUrl = () => {
    const login = new URL("/login", publicRequestOrigin(request));
    const destination = studyReturnPath(
      request.nextUrl.pathname + request.nextUrl.search,
    );
    if (destination && destination !== "/")
      login.searchParams.set("next", destination);
    return login;
  };
  const isPublic =
    request.nextUrl.pathname === "/login" ||
    request.nextUrl.pathname === "/offline" ||
    request.nextUrl.pathname === "/dk-offline-sw.js" ||
    request.nextUrl.pathname.startsWith("/api/auth/") ||
    request.nextUrl.pathname === "/api/cron/supabase-activity";
  if (config) {
    const supabase = createServerClient(config.url, config.key, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(values, headers) {
          values.forEach(({ name, value }) => request.cookies.set(name, value));
          // Recreate the forwarding response only after the request cookies have
          // been updated. The response carries both the refreshed browser cookies
          // and the refreshed request cookie header for the server render.
          response = NextResponse.next({ request });
          values.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
          Object.entries(headers).forEach(([key, value]) =>
            response.headers.set(key, value),
          );
        },
      },
    });
    const { data, error } = await supabase.auth.getClaims();
    if ((!data?.claims || error) && !isPublic) {
      if (request.nextUrl.pathname.startsWith("/api/"))
        response = copyAuthCookies(
          response,
          NextResponse.json(
            { error: "Oturum açmanız gerekiyor.", code: "LOGIN_REQUIRED" },
            { status: 401 },
          ),
        );
      else
        response = copyAuthCookies(response, NextResponse.redirect(loginUrl()));
    } else if (
      data?.claims?.sub &&
      enforced() &&
      /^\/(goethe|fsp|voice|voice-practice)(?:\/|$)/.test(path)
    ) {
      try {
        await requirePremium({ db: supabase, userId: data.claims.sub });
      } catch {
        response = copyAuthCookies(
          response,
          NextResponse.redirect(
            new URL("/premium", publicRequestOrigin(request)),
          ),
        );
      }
    }
  } else if (!isPublic) {
    response = request.nextUrl.pathname.startsWith("/api/")
      ? NextResponse.json(
          {
            error: "Oturum bağlantısı henüz hazır değil.",
            code: "AUTH_UNAVAILABLE",
          },
          { status: 503 },
        )
      : NextResponse.redirect(loginUrl());
  }
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Vary", "Cookie");
  return response;
}
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|logo-deutscher-kater(?:-dark)?\\.png|login-(?:dalga-boyu|yanki)\\.svg|translation-mark\\.png|icon\\.png|apple-icon\\.png).*)",
  ],
};
