// Actual Supabase Auth sessions for the already authorized isolated Preview members.
// A magic link is generated and verified in memory; no email is sent or token logged.
import assert from "node:assert/strict";
import { mkdir, readFile, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const preview = "ivhuyfuzatwaptukcuck";
const previewMembers = {
  preview: "496fdfb9-31ae-4e8d-a5f3-542c54a21240",
  mert: "0d9f6fad-252f-44ff-af99-801ba3ec7d5f",
  kardelen: "2373c084-7fc1-482a-8089-8d1ee20ff424",
};
const timedFetch = (input, init) =>
  fetch(input, { ...init, signal: AbortSignal.timeout(15000) });

// Creating another link for the same test identity can invalidate the link
// before its first verifier exchanges it. Never serialize established sessions.
async function exchangeOneLink(userId, exchange) {
  const guard = join(tmpdir(), `dk-r19-preview-auth-${userId}.lock`);
  const deadline = Date.now() + 40_000;
  for (;;) {
    try {
      await mkdir(guard, { mode: 0o700 });
      break;
    } catch (error) {
      if (error.code !== "EEXIST" || Date.now() >= deadline) throw error;
      await setTimeout(130);
    }
  }
  try {
    return await exchange();
  } finally {
    await rmdir(guard);
  }
}

export async function previewSession(handle = "preview") {
  const userId = previewMembers[handle];
  assert.ok(userId, "Member must belong to the reviewed Preview roster");
  const cfg = parseEnv(
    await readFile(".vercel/.env.r19.preview.local", "utf8"),
  );
  const secrets = parseEnv(
    await readFile(".env.r19-preview-auth.local", "utf8"),
  );
  const url = `https://${preview}.supabase.co`;
  assert.equal(new URL(cfg.NEXT_PUBLIC_SUPABASE_URL).origin, url);
  assert.ok(secrets.SUPABASE_SERVICE_ROLE_KEY?.startsWith("sb_secret_"));
  const admin = createClient(url, secrets.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { fetch: timedFetch },
  });
  const identified = await admin.auth.admin.getUserById(userId);
  assert.ok(
    identified.data?.user?.id === userId && identified.data.user.email,
    "Existing Preview Auth account unavailable",
  );
  const cookieJar = new Map();
  const db = createServerClient(url, cfg.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    global: { fetch: timedFetch },
    cookies: {
      getAll: () => [...cookieJar.values()],
      setAll: (values) => {
        for (const c of values) cookieJar.set(c.name, c);
      },
    },
  });
  const verified = await exchangeOneLink(userId, async () => {
    const link = await admin.auth.admin.generateLink({
      type: "magiclink",
      email: identified.data.user.email,
    });
    assert.ok(
      link.data?.user?.id === userId && link.data?.properties?.hashed_token,
      "Preview Auth link unavailable",
    );
    return db.auth.verifyOtp({
      type: "email",
      token_hash: link.data.properties.hashed_token,
    });
  });
  assert.ok(
    verified.data?.session && verified.data.user?.id === userId,
    `Preview Auth verification failed (${verified.error?.status ?? 0})`,
  );
  const membership = await db
    .from("private_app_members")
    .select("handle,is_active")
    .eq("user_id", userId)
    .single();
  assert.ok(
    membership.data?.handle === handle && membership.data.is_active,
    "Preview membership not verified under the actual user JWT",
  );
  assert.ok(cookieJar.size > 0, "No server session cookie issued");
  return {
    db,
    admin,
    handle,
    userId,
    cookies: () => [...cookieJar.values()].filter((c) => c.value),
    signOut: async () => {
      await db.auth.signOut({ scope: "local" });
    },
  };
}

export function hostedFetch(session, origin, path, options = {}) {
  assert.ok(
    /^https:\/\/(?:deutscher-kater-[a-z0-9-]+\.vercel\.app|r19-acceptance\.deutscher-kater\.pages\.dev)$/.test(
      origin,
    ),
    "Only the verified Preview hosts can receive Preview cookies",
  );
  assert.ok(path.startsWith("/") && !path.startsWith("//"));
  const headers = new Headers(options.headers);
  headers.set(
    "cookie",
    session
      .cookies()
      .map(({ name, value }) => `${name}=${value}`)
      .join("; "),
  );
  if (options.method && options.method !== "GET") headers.set("origin", origin);
  return fetch(origin + path, {
    ...options,
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(165000),
  });
}
