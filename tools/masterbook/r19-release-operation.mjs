/* Bundled only into a short-lived, detached Production release function.
   No keys, session cookies, object paths or learner text leave this process. */
import assert from "node:assert/strict";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const project = "fjjkjjupkbbdfsmunmxh";
const url = `https://${project}.supabase.co`;
const vercel = "https://deutscher-kater.vercel.app";
const pages = "https://deutscher-kater.pages.dev";
const editionId = "45c52e21-1a5e-5055-b1e5-2d3035261c68";
const bucket = "audio-private";
const legacyObjects = 88;
const qa = process.env.DK_RELEASE_QA_BUILD;
const activity = JSON.parse(process.env.DK_RELEASE_ACTIVITY_BUILD ?? "{}");
const verifyOnly = process.env.DK_RELEASE_VERIFY_ONLY_BUILD === "1";

const timed = (input, init) =>
  fetch(input, { ...init, signal: AbortSignal.timeout(18000) });
const json = (res, status, body) => {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(body));
};
function authorized(req) {
  if (
    req.method !== "POST" ||
    req.url !== "/api/r19-release-operation" ||
    req.headers.origin ||
    !/^deutscher-kater-[a-z0-9]+-mert-ks-projects\.vercel\.app$/.test(
      String(req.headers.host ?? ""),
    ) ||
    Date.now() > Number(process.env.DK_RELEASE_EXPIRY_BUILD)
  )
    return false;
  const key = req.headers["x-dk-release-key"];
  if (typeof key !== "string" || !/^[0-9a-f]{64}$/.test(key)) return false;
  const expected = Buffer.from(process.env.DK_RELEASE_HASH_BUILD ?? "", "hex");
  const actual = createHash("sha256").update(key).digest();
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function clients() {
  assert.equal(process.env.VERCEL_ENV, "production");
  assert.equal(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin, url);
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  assert.ok(
    secret && secret !== "[SENSITIVE]" && publicKey && secret !== publicKey,
  );
  return {
    publicKey,
    admin: createClient(url, secret, {
      global: { fetch: timed },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    }),
  };
}
async function withQa({ admin, publicKey }, run) {
  assert.match(qa ?? "", /^[0-9a-f-]{36}$/);
  const found = await admin.auth.admin.getUserById(qa);
  assert.ok(found.data?.user?.id === qa && found.data.user.email);
  const link = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: found.data.user.email,
  });
  assert.ok(link.data?.user?.id === qa && link.data.properties?.hashed_token);
  const jar = new Map();
  const db = createServerClient(url, publicKey, {
    global: { fetch: timed },
    cookies: {
      getAll: () => [...jar.values()],
      setAll: (values) => values.forEach((v) => jar.set(v.name, v)),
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
      .filter((x) => x.value)
      .map((x) => x.name + "=" + x.value)
      .join("; ");
    assert.ok(cookie);
    return await run(db, cookie);
  } finally {
    await db.auth.signOut({ scope: "local" });
  }
}
async function inventory(admin) {
  const [b, metadata] = await Promise.all([
    admin.storage.getBucket(bucket),
    admin
      .from("audio_assets")
      .select("storage_path")
      .eq("storage_bucket", bucket),
  ]);
  assert.ok(!b.error && b.data?.id === bucket && !b.data.public);
  assert.ok(
    !metadata.error &&
      Array.isArray(metadata.data) &&
      metadata.data.length === legacyObjects,
  );
  const expected = new Set(metadata.data.map((x) => x.storage_path));
  assert.equal(expected.size, legacyObjects);
  const actual = [];
  async function list(prefix, depth) {
    assert.ok(depth < 8 && actual.length <= legacyObjects);
    for (let offset = 0; offset < 300; offset += 100) {
      const page = await admin.storage.from(bucket).list(prefix, {
        limit: 100,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      assert.ok(!page.error && Array.isArray(page.data));
      for (const item of page.data) {
        const path = prefix ? prefix + "/" + item.name : item.name;
        if (item.id) {
          assert.ok(expected.has(path) && !path.startsWith("tts/r19-live-v1/"));
          actual.push(path);
        } else await list(path, depth + 1);
      }
      if (page.data.length < 100) return;
    }
    throw Error("inventory bounds");
  }
  await list("", 0);
  assert.equal(new Set(actual).size, actual.length);
  return {
    paths: actual,
    objects: actual.length,
    metadata: expected.size,
    exactLegacyPaths: actual.length === expected.size,
  };
}
async function cleanGate(admin) {
  const hold = await Promise.all(
    [vercel, pages].map((host) =>
      timed(host + "/learn/R19-T-001", { redirect: "manual" }),
    ),
  );
  for (const r of hold) {
    assert.ok(
      r.status === 503 && r.headers.get("x-dk-r19-release") === "maintenance",
    );
    await r.body?.cancel();
  }
  const [ed, staged] = await Promise.all([
    admin
      .from("material_editions")
      .select("is_active")
      .eq("id", editionId)
      .single(),
    admin
      .from("exercises")
      .select("id", { count: "exact", head: true })
      .eq("material_edition_id", editionId),
  ]);
  assert.ok(
    !ed.error &&
      ed.data?.is_active === false &&
      !staged.error &&
      staged.count === 446,
  );
}
async function smoke(client, host) {
  return withQa(client, async (db, cookie) => {
    const paths = [
      "/",
      "/curriculum",
      "/learn/R19-T-001",
      "/today",
      "/progress",
      "/practice?goal=R19-O-001",
    ];
    const headers = { cookie };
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
        signal: AbortSignal.timeout(100000),
      });
    const checks = [];
    const synthetic = {};
    const verify = async (name, run) => {
      try {
        await run();
        checks.push({ name, status: "PASS" });
      } catch {
        checks.push({ name, status: "FAIL" });
      }
    };
    await verify("session-reader", async () => {
      await Promise.all(
        paths.map(async (path) => {
          const r = await timed(host + path, { headers, redirect: "manual" });
          assert.equal(r.status, 200);
          const text = await r.text();
          assert.ok(
            text.length > 5000 && !text.includes('action="/api/auth/login"'),
          );
          if (path.startsWith("/learn"))
            assert.ok(text.includes("r19-t001-n002"));
        }),
      );
      const cross = await db
        .from("study_preferences")
        .select("user_id")
        .neq("user_id", qa);
      assert.ok(!cross.error && cross.data?.length === 0);
    });
    await verify("search-and-retired-apis", async () => {
      const r = await timed(host + "/api/r19/search?q=Dativ", {
        headers,
        redirect: "manual",
      });
      assert.equal(r.status, 200);
      assert.ok(
        (await r.json()).some((x) => /^R19-T-\d{3}$/.test(x.topic_code)),
      );
      const retired = await post("/api/simulations/grade", {});
      assert.equal(retired.status, 410);
      await retired.body?.cancel();
    });
    await verify("gemini-translation", async () => {
      const r = await post("/api/translate", {
        text: "Guten Morgen.",
        source: "de",
        target: "tr",
      });
      assert.equal(r.status, 200);
      assert.match((await r.json()).translatedText, /günaydın/i);
    });
    await verify("gemini-tutor", async () => {
      const requestId = randomUUID();
      synthetic.tutorRequestId = requestId;
      const r = await post("/api/tutor", {
        editionId,
        topicCode: "R19-T-001",
        mode: "chat",
        requestId,
        message: "Heute beginnt der Kurs um neun. Çekimli fiil neden burada?",
      });
      assert.equal(r.status, 200);
      const turns = (await r.text()).trim().split("\n").map(JSON.parse);
      assert.equal(turns.at(-1).type, "done");
      assert.ok(
        turns.some(
          (e) =>
            e.type === "text" &&
            /ikinci|V2/i.test(e.text) &&
            !/<ctrl\d+/i.test(e.text),
        ),
      );
      const result = await db
        .from("tutor_messages")
        .select("model_provider,model_name")
        .eq("request_id", requestId)
        .eq("role", "assistant")
        .single();
      assert.ok(
        result.data?.model_provider === "gemini-live" &&
          result.data.model_name === "gemini-3.8-live",
      );
    });
    await verify("gemini-formative-feedback", async () => {
      const state = () =>
        db
          .from("user_objective_state")
          .select("objective_id,mastery_score,last_attempt_at,next_review_at")
          .eq("user_id", qa)
          .eq("objective_id", activity.objective_id);
      const before = await state();
      assert.ok(!before.error);
      const requestId = randomUUID();
      synthetic.practiceRequestId = requestId;
      const r = await post("/api/r19/practice/open", {
        editionId,
        exerciseCode: activity.code,
        contentHash: activity.content_sha256,
        response: "Heute ich lerne Deutsch.",
        confidence: 2,
        requestId,
        retryOf: null,
      });
      assert.equal(r.status, 200);
      const value = await r.json();
      if (Number.isInteger(value.attemptId))
        synthetic.attemptId = value.attemptId;
      assert.ok(value.saved && !value.pending && !("score" in value));
      assert.match(
        value.feedback?.correctedText ?? "",
        /Heute lerne ich Deutsch/i,
      );
      const stored = await db
        .from("exercise_attempts")
        .select(
          "grading_status,model_provider,model_name,score,grading_feedback",
        )
        .eq("id", value.attemptId)
        .single();
      assert.ok(
        stored.data?.grading_status === "graded" &&
          stored.data.model_provider === "gemini-live" &&
          stored.data.model_name === "gemini-3.8-live" &&
          stored.data.score === null &&
          stored.data.grading_feedback.assessmentDimension ===
            "formative_response",
      );
      const after = await state();
      assert.ok(!after.error);
      assert.deepEqual(after.data, before.data);
    });
    for (const [locale, text] of [
      ["de-DE", "Heute beginnt der Kurs um neun."],
      ["tr-TR", "Kurs bugün saat dokuzda başlıyor."],
    ]) {
      await verify("private-gemini-wav-" + locale, async () => {
        const r = await post("/api/r19/audio", {
          editionId,
          topicCode: "R19-T-001",
          sourceId: "r19-t001-n002",
          locale,
          text,
        });
        assert.equal(r.status, 200);
        const value = await r.json();
        assert.ok(
          value.mimeType === "audio/wav" &&
            /^[0-9a-f]{64}$/.test(value.assetId),
        );
        const signed = new URL(value.audioUrl);
        assert.ok(
          signed.origin === url &&
            signed.pathname.includes(
              "/object/sign/audio-private/tts/r19-live-v1/",
            ) &&
            signed.searchParams.has("token"),
        );
        const wav = await timed(signed, { redirect: "error" });
        assert.equal(wav.status, 200);
        const bytes = Buffer.from(await wav.arrayBuffer());
        assert.ok(
          bytes.length > 44 &&
            bytes.toString("ascii", 0, 4) === "RIFF" &&
            bytes.toString("ascii", 8, 12) === "WAVE" &&
            bytes.readUInt32LE(24) === 24000,
        );
        const a = await client.admin
          .from("audio_assets")
          .select("provider,locale")
          .eq("asset_id", value.assetId)
          .single();
        assert.ok(
          a.data?.provider === "gemini-live" && a.data.locale === locale,
        );
      });
    }
    return {
      host,
      status: checks.every((x) => x.status === "PASS") ? "PASS" : "FAIL",
      model: "gemini-3.8-live",
      checks,
      synthetic,
    };
  });
}

async function verifyReaders(client, host) {
  return withQa(client, async (db, cookie) => {
    const pages = [
      ["/", "Merhaba, Preview."],
      ["/curriculum", "/learn/R19-T-001"],
      ["/learn/R19-T-001", "r19-t001-n002"],
      ["/today", "Bugün için çalışma önerileri"],
      ["/progress", "Kitabındaki işaretler"],
      ["/practice?goal=R19-O-001", "BİRLİKTE UYGULAYALIM"],
    ];
    const checks = [];
    const run = async (name, test) => {
      const start = performance.now();
      try {
        const http = await test();
        checks.push({
          name,
          http,
          status: "PASS",
          ms: Math.round(performance.now() - start),
        });
      } catch (error) {
        const status = ["HTTP", "CONTENT", "ACCESS", "SLOW"].includes(
          error?.message,
        )
          ? error.message
          : "TRANSPORT";
        checks.push({
          name,
          status,
          ms: Math.round(performance.now() - start),
        });
      }
    };
    const get = (path) =>
      timed(host + path, { headers: { cookie }, redirect: "manual" });
    const requireValue = (ok, code) => {
      if (!ok) throw Error(code);
    };
    // Two parallel page loads exercise normal navigation without flooding the database.
    for (let i = 0; i < pages.length; i += 2) {
      await Promise.all(
        pages.slice(i, i + 2).map(([path, marker]) =>
          run(path, async () => {
            const start = performance.now();
            const r = await get(path);
            requireValue(r.status === 200, "HTTP");
            const html = await r.text();
            requireValue(
              html.includes(marker) &&
                !html.includes("Şu an yükleyemedik.") &&
                !html.includes("Veriler şu anda yüklenemiyor") &&
                !html.includes('action="/api/auth/login"'),
              "CONTENT",
            );
            requireValue(performance.now() - start < 12000, "SLOW");
            return r.status;
          }),
        ),
      );
    }
    await run("R19 search", async () => {
      const r = await get("/api/r19/search?q=Dativ");
      requireValue(r.status === 200, "HTTP");
      const hits = await r.json();
      requireValue(
        Array.isArray(hits) &&
          hits.some((h) => /^R19-T-\d{3}$/.test(h.topic_code)),
        "CONTENT",
      );
      return r.status;
    });
    await run("retired simulation grader", async () => {
      const r = await timed(host + "/api/simulations/grade", {
        method: "POST",
        headers: { cookie, origin: host, "content-type": "application/json" },
        body: "{}",
        redirect: "manual",
      });
      requireValue(r.status === 410, "HTTP");
      requireValue((await r.json()).code === "ACTIVITY_RETIRED", "CONTENT");
      return r.status;
    });
    await run("other learners' preferences hidden", async () => {
      const r = await db
        .from("study_preferences")
        .select("user_id")
        .neq("user_id", qa);
      requireValue(!r.error && r.data?.length === 0, "ACCESS");
      return r.status;
    });
    return {
      host,
      status: checks.every((x) => x.status === "PASS") ? "PASS" : "FAIL",
      checks,
    };
  });
}

export default async function releaseOperation(req, res) {
  const op = req.headers["x-dk-release-operation"];
  const allowed = verifyOnly
    ? ["health", "verify-vercel", "verify-pages"]
    : ["probe", "purge", "smoke-vercel", "smoke-pages"];
  if (!authorized(req) || !allowed.includes(op))
    return json(res, 404, { status: "NOT_FOUND" });
  let phase = "production-binding";
  try {
    const client = clients();
    if (verifyOnly) {
      phase = "genuine-production-auth";
      if (op === "health") {
        await withQa(client, async () => true);
        return json(res, 200, { status: "PASS", project, realQaAuth: true });
      }
      phase = "reader-verification";
      const result = await verifyReaders(
        client,
        op === "verify-vercel" ? vercel : pages,
      );
      return json(res, result.status === "PASS" ? 200 : 412, result);
    }
    if (op === "probe") {
      phase = "exact-private-storage";
      const { objects, metadata, exactLegacyPaths } = await inventory(
        client.admin,
      );
      assert.ok(objects === legacyObjects && exactLegacyPaths);
      phase = "genuine-production-auth";
      await withQa(client, async () => true);
      return json(res, 200, {
        status: "PASS",
        project,
        objects,
        metadata,
        exactLegacyPaths,
        realQaAuth: true,
      });
    }
    if (op === "purge") {
      phase = "bounded-cutover-gate";
      await cleanGate(client.admin);
      phase = "exact-legacy-objects";
      const before = await inventory(client.admin);
      if (before.paths.length) {
        const removed = await client.admin.storage
          .from(bucket)
          .remove(before.paths);
        assert.ok(!removed.error);
      }
      phase = "verify-remaining-objects";
      const after = await inventory(client.admin);
      assert.equal(after.objects, 0);
      return json(res, 200, {
        status: "PASS",
        project,
        removedNow: before.objects,
        remaining: after.objects,
        originalLegacyMetadata: after.metadata,
      });
    }
    phase = "live-smoke";
    const result = await smoke(client, op === "smoke-vercel" ? vercel : pages);
    return json(res, result.status === "PASS" ? 200 : 412, result);
  } catch {
    return json(res, 412, { status: "CHECK_FAILED_NO_PROOF", phase });
  }
}
