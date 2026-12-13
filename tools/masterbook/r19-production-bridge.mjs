// Local release helper. The existing Production service key is never written to disk or returned.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const project = "fjjkjjupkbbdfsmunmxh";
const url = `https://${project}.supabase.co`;
const origin = "https://deutscher-kater.vercel.app";
const pages = "https://deutscher-kater.pages.dev";
const bucket = "audio-private";
const editionId = "45c52e21-1a5e-5055-b1e5-2d3035261c68";
const qa = process.env.DK_RELEASE_QA_ID;
const publishable = process.env.DK_RELEASE_PUBLISHABLE;
assert.match(qa ?? "", /^[a-f0-9-]{36}$/);
assert.match(publishable ?? "", /^sb_publishable_[A-Za-z0-9_-]+$/);

const timed = (input, init) =>
  fetch(input, { ...init, signal: AbortSignal.timeout(20000) });
const folder = await mkdtemp(join(tmpdir(), "dk-r19-prod-"));
await chmod(folder, 0o700);
const socket = join(folder, "c");
const formPath = "/" + randomBytes(24).toString("hex");
let admin;
let receiving = false;
let working = false;
const html = (res, status, body) => {
  res.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "content-security-policy":
      "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    "referrer-policy": "same-origin",
    "x-content-type-options": "nosniff",
  });
  res.end(body);
};
const browser = createServer(async (req, res) => {
  const local = `http://127.0.0.1:${browser.address().port}`;
  if (req.url !== formPath || req.headers.host !== new URL(local).host)
    return html(res, 404, "Bulunamadı.");
  if (req.method === "GET" && !admin)
    return html(
      res,
      200,
      '<!doctype html><meta charset="utf-8"><title>Deutscher kater — yerel yayın doğrulaması</title><h1>Deutscher kater: üretim bağlantısı</h1><p>Bu geçici yerel form değeri yalnız süreç belleğinde kullanır.</p><form method="post" autocomplete="off"><label for="k">Mevcut sunucu anahtarı</label> <input id="k" name="k" type="password" required autocomplete="new-password" maxlength="256"><button>Doğrula</button></form>',
    );
  if (
    admin ||
    receiving ||
    req.method !== "POST" ||
    !(
      req.headers.origin === local ||
      (req.headers.origin === "null" &&
        req.headers["sec-fetch-site"] === "same-origin")
    )
  )
    return html(res, 403, "Geçersiz veya kullanılmış form.");
  receiving = true;
  try {
    let payload = "";
    for await (const chunk of req) {
      payload += chunk;
      if (payload.length > 512) throw Error("input");
    }
    const key = new URLSearchParams(payload).get("k");
    payload = "";
    assert.match(key ?? "", /^sb_secret_[A-Za-z0-9_-]{20,220}$/);
    const candidate = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: { fetch: timed },
    });
    const [user, found] = await Promise.all([
      candidate.auth.admin.getUserById(qa),
      candidate.storage.getBucket(bucket),
    ]);
    assert.ok(
      user.data?.user?.id === qa &&
        found.data?.id === bucket &&
        !found.data.public,
    );
    admin = candidate;
    html(
      res,
      200,
      "<!doctype html><meta charset=utf-8><title>Bağlantı doğrulandı</title><h1>Üretim bağlantısı doğrulandı</h1><p>Bu sekme kapatılabilir. Sürüm veya veri değiştirilmedi.</p>",
    );
    console.log(
      JSON.stringify({
        status: "PRODUCTION_AUTH_AND_PRIVATE_BUCKET_CONFIRMED",
      }),
    );
    browser.close();
  } catch {
    html(res, 400, "Anahtar bu üretim projesinde doğrulanamadı.");
  } finally {
    receiving = false;
  }
});
async function oldAudio() {
  const metadata = await admin
    .from("audio_assets")
    .select("storage_path")
    .eq("storage_bucket", bucket);
  assert.ok(!metadata.error && metadata.data.length < 500);
  const all = [];
  async function ls(prefix, depth) {
    assert.ok(depth <= 7 && all.length < 500);
    for (let offset = 0; ; offset += 100) {
      const page = await admin.storage.from(bucket).list(prefix, {
        limit: 100,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      assert.ok(!page.error && Array.isArray(page.data));
      for (const item of page.data) {
        const path = prefix ? prefix + "/" + item.name : item.name;
        if (item.id) all.push(path);
        else await ls(path, depth + 1);
      }
      if (page.data.length < 100) return;
    }
  }
  await ls("", 0);
  assert.ok(all.every((path) => !path.startsWith("tts/r19-live-v1/")));
  const paths = metadata.data.map((x) => x.storage_path);
  return {
    objects: all.length,
    metadata: paths.length,
    exactLegacyPaths:
      all.length === paths.length && all.every((path) => paths.includes(path)),
  };
}
async function hostedSmoke() {
  const user = await admin.auth.admin.getUserById(qa);
  assert.ok(user.data?.user?.email);
  const link = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: user.data.user.email,
  });
  assert.ok(link.data?.user?.id === qa && link.data.properties?.hashed_token);
  const jar = new Map();
  const db = createServerClient(url, publishable, {
    global: { fetch: timed },
    cookies: {
      getAll: () => [...jar.values()],
      setAll: (values) => values.forEach((value) => jar.set(value.name, value)),
    },
  });
  try {
    const signed = await db.auth.verifyOtp({
      type: "email",
      token_hash: link.data.properties.hashed_token,
    });
    assert.equal(signed.data.user?.id, qa);
    const member = await db
      .from("private_app_members")
      .select("handle,is_active")
      .eq("user_id", qa)
      .single();
    assert.ok(member.data?.handle === "preview" && member.data.is_active);
    const cookie = [...jar.values()]
      .filter((c) => c.value)
      .map((c) => c.name + "=" + c.value)
      .join("; ");
    assert.ok(cookie);
    async function smoke(host) {
      const headers = { cookie };
      for (const path of [
        "/",
        "/curriculum",
        "/learn/R19-T-001",
        "/today",
        "/progress",
        "/practice?goal=R19-O-001",
      ]) {
        const r = await timed(host + path, { headers, redirect: "manual" });
        assert.equal(r.status, 200);
        const body = await r.text();
        assert.ok(
          body.length > 5000 && !body.includes('action="/api/auth/login"'),
        );
        if (path.startsWith("/learn"))
          assert.ok(body.includes("r19-t001-n002"));
      }
      const search = await timed(host + "/api/r19/search?q=Dativ", {
        headers,
        redirect: "manual",
      });
      assert.equal(search.status, 200);
      assert.ok(
        (await search.json()).some((x) => /^R19-T-\d{3}$/.test(x.topic_code)),
      );
      const post = (path, body) =>
        fetch(host + path, {
          method: "POST",
          headers: {
            ...headers,
            origin: host,
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
          redirect: "manual",
          signal: AbortSignal.timeout(110000),
        });
      const translation = await post("/api/translate", {
        text: "Guten Morgen.",
        source: "de",
        target: "tr",
      });
      assert.equal(translation.status, 200);
      assert.match((await translation.json()).translatedText, /günaydın/i);
      const requestId = randomUUID();
      const tutor = await post("/api/tutor", {
        editionId,
        topicCode: "R19-T-001",
        mode: "chat",
        requestId,
        message: "Heute beginnt der Kurs um neun. Çekimli fiil neden burada?",
      });
      assert.equal(tutor.status, 200);
      const turns = (await tutor.text()).trim().split("\n").map(JSON.parse);
      assert.equal(turns.at(-1).type, "done");
      assert.ok(
        turns.some((e) => e.type === "text" && /ikinci|V2/i.test(e.text)),
      );
      const meta = await db
        .from("tutor_messages")
        .select("model_provider,model_name")
        .eq("request_id", requestId)
        .eq("role", "assistant")
        .single();
      assert.ok(
        meta.data?.model_provider === "gemini-live" &&
          meta.data.model_name === "gemini-3.8-live",
      );
      return {
        host,
        auth: true,
        pages: 6,
        source: true,
        translation: true,
        tutor: true,
        model: meta.data.model_name,
      };
    }
    return await Promise.all([smoke(origin), smoke(pages)]);
  } finally {
    await db.auth.signOut({ scope: "local" });
  }
}
const control = createServer(async (req, res) => {
  res.setHeader("content-type", "application/json");
  res.setHeader("cache-control", "no-store");
  try {
    if (req.method === "GET" && req.url === "/state")
      return res.end(JSON.stringify({ project, authenticated: !!admin }));
    if (!admin || working) {
      res.statusCode = 409;
      return res.end('{"status":"NOT_READY_OR_BUSY"}');
    }
    working = true;
    let result;
    try {
      if (req.method === "GET" && req.url === "/old-audio")
        result = { status: "PASS", ...(await oldAudio()) };
      else if (
        req.method === "POST" &&
        req.url === "/purge-verified-legacy-audio"
      ) {
        const hold = await timed(origin + "/learn/R19-T-001", {
          redirect: "manual",
        });
        assert.ok(
          hold.status === 503 &&
            hold.headers.get("x-dk-r19-release") === "maintenance",
        );
        await hold.body?.cancel();
        const active = await admin
          .from("material_editions")
          .select("is_active")
          .eq("id", editionId)
          .single();
        assert.ok(!active.error && active.data?.is_active === false);
        const before = await oldAudio();
        assert.ok(
          before.objects === 88 &&
            before.metadata === 88 &&
            before.exactLegacyPaths,
        );
        const removed = await admin.storage.emptyBucket(bucket);
        assert.ok(!removed.error);
        const after = await oldAudio();
        assert.equal(after.objects, 0);
        result = {
          status: "PASS",
          removedLegacyObjects: before.objects,
          remainingObjects: 0,
        };
      } else if (req.method === "POST" && req.url === "/hosted-smoke") {
        result = { status: "PASS", results: await hostedSmoke() };
      } else {
        res.statusCode = 404;
        result = { status: "UNKNOWN_OPERATION" };
      }
    } finally {
      working = false;
    }
    res.end(JSON.stringify(result));
  } catch {
    res.statusCode = 412;
    res.end('{"status":"CHECK_FAILED_NO_PROOF"}');
  }
});
await new Promise((resolve) => control.listen(socket, resolve));
await chmod(socket, 0o600);
await new Promise((resolve) => browser.listen(0, "127.0.0.1", resolve));
console.log(
  JSON.stringify({
    socket,
    form: `http://127.0.0.1:${browser.address().port}${formPath}`,
  }),
);
const stop = async () => {
  admin = undefined;
  browser.close();
  control.close();
  await rm(folder, { recursive: true, force: true });
  process.exit(0);
};
setTimeout(stop, 40 * 60 * 1000).unref();
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
