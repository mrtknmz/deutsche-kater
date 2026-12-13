// Authenticated, real Preview HTTP acceptance. Only synthetic answers are submitted.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { hostedFetch, previewSession } from "./r19-hosted-session.mjs";

const receiptDirectory = process.env.R19_HOSTED_RECEIPT_DIR;
assert.ok(!receiptDirectory || /^artifacts\/r19\/P\d+$/.test(receiptDirectory));
const dir = receiptDirectory ?? "artifacts/r19/P6";
const pages = process.argv.includes("--pages");
const selected = process.argv.find((x) => x.startsWith("--only="))?.slice(7);
const selection = selected?.split(",").filter(Boolean);
const deploy = JSON.parse(
  await readFile(dir + (receiptDirectory ? "/preview-create.json" : "/vercel_preview_gemini_deploy.json"), "utf8"),
);
if (receiptDirectory) assert.equal(deploy.deployment.target, null, "Use only for isolated Preview tests");
const origin = pages
  ? "https://r19-acceptance.deutscher-kater.pages.dev"
  : new URL(deploy.deployment.url).origin;
const release = JSON.parse(await readFile("content/r19/release.json", "utf8"));
const bank = JSON.parse(
  await readFile("content/r19/activities.authoring.json", "utf8"),
);
const editionId = release.edition_id;
const topicCode = "R19-T-001";
const model = "gemini-3.8-live";
const provider = "gemini-live";
const session = await previewSession();
const entries = [];
async function verify(name, run) {
  if (selection && !selection.includes(name)) return;
  const started = Date.now();
  let item;
  try {
    item = { name, status: "PASS", ms: Date.now() - started, ...(await run()) };
    item.ms = Date.now() - started;
  } catch (error) {
    // Only assertions assembled here are logged, never raw provider, DB or Auth payloads.
    item = {
      name,
      status: "FAIL",
      ms: Date.now() - started,
      reason:
        error instanceof assert.AssertionError
          ? String(error.message).split("\n")[0].slice(0, 180)
          : error?.name || "ERROR",
    };
  }
  entries.push(item);
  console.log(JSON.stringify(item));
}
const get = (path) => hostedFetch(session, origin, path);
const post = (path, body) =>
  hostedFetch(session, origin, path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
async function result(response, expected = 200) {
  const body = await response.json().catch(() => null);
  const safeCode =
    typeof body?.code === "string" && /^[A-Z_]+$/.test(body.code)
      ? body.code
      : "";
  assert.equal(
    response.status,
    expected,
    `HTTP ${response.status} (expected ${expected}) ${safeCode}`,
  );
  assert.ok(body && typeof body === "object", "No JSON data");
  return body;
}
async function tutor(input) {
  const response = await post("/api/tutor", input);
  assert.equal(response.status, 200, `Tutor HTTP ${response.status}`);
  assert.match(response.headers.get("content-type"), /application\/x-ndjson/);
  const messages = (await response.text())
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.ok(
    messages.at(-1)?.type === "done",
    `Tutor stopped at ${messages.at(-1)?.type}`,
  );
  const answer = messages
    .filter((m) => m.type === "text")
    .map((m) => m.text)
    .join("");
  const sources = messages.find((m) => m.type === "sources")?.sources;
  assert.ok(
    answer.trim().length > 25 && Array.isArray(sources),
    "Tutor answer or sources missing",
  );
  assert.ok(
    !/<\/?think\b|(?:^|\n)\s*(?:İşlev|Biçim|Karar):/i.test(answer),
    "Tutor exposed an internal/template label",
  );
  return {
    answer,
    sources,
    threadId: messages.find((m) => m.type === "thread")?.threadId,
  };
}
const audio = { editionId, topicCode, sourceId: "r19-t001-n002" };

try {
  await verify("shell", async () => {
    const paths = [
      "/",
      "/curriculum",
      "/today",
      "/progress",
      "/errors",
      "/settings",
      "/tutor",
      "/practice?goal=R19-O-001",
      "/learn/R19-T-001",
    ];
    for (const path of paths) {
      const response = await get(path);
      assert.equal(response.status, 200, `${path} HTTP ${response.status}`);
      const html = await response.text();
      assert.ok(
        html.length > 5000 && !html.includes('action="/api/auth/login"'),
        `Signed-in HTML missing: ${path}`,
      );
      if (path === "/learn/R19-T-001")
        assert.ok(
          html.includes("r19-t001-n002") && html.includes("Fiilin iki parçası"),
          "Lesson or diagram missing",
        );
      if (path.startsWith("/practice?"))
        assert.ok(
          html.includes("R19-O-001__OPEN_V1"),
          "Live R19 practice missing",
        );
    }
    const hits = await result(await get("/api/r19/search?q=Dativ"));
    assert.ok(
      hits.length && hits.every((h) => /^R19-T-\d{3}$/.test(h.topic_code)),
      "No R19 search results",
    );
    return { pages: paths.length, searchHits: hits.length };
  });
  await verify("tutor", async () => {
    const body = {
      editionId,
      mode: "chat",
      topicCode,
      requestId: randomUUID(),
      message:
        "Heute beginnt der Kurs um neun. Ana cümlede çekimli fiil neden burada? Kuralı Türkçe açıklar mısın?",
    };
    const output = await tutor(body);
    assert.match(output.answer, /ikinci|V2/i, "Expected V2 rule missing");
    assert.ok(
      output.sources.some((s) => s.href.startsWith("/learn/R19-T-001#")),
      "Expected verified book anchor missing",
    );
    const repeat = await tutor(body);
    assert.deepEqual(
      repeat,
      output,
      "Repeating the request changed the committed turn",
    );
    const log = await session.db
      .from("tutor_messages")
      .select("role,model_provider,model_name,material_edition_id")
      .eq("user_id", session.userId)
      .eq("request_id", body.requestId)
      .eq("role", "assistant")
      .single();
    assert.ok(
      !log.error &&
        log.data?.model_provider === provider &&
        log.data.model_name === model &&
        log.data.material_edition_id === editionId,
      "Live model attribution missing on committed answer",
    );
    return {
      provider,
      model,
      idempotent: true,
      sources: output.sources.length,
      threadId: output.threadId,
    };
  });
  await verify("translate", async () => {
    const tests = [
      [
        { text: "Ich hätte gern einen Kaffee.", source: "de", target: "tr" },
        /kahve/i,
      ],
      [
        {
          text: "Günaydın, bir kahve rica ediyorum.",
          source: "tr",
          target: "de",
        },
        /kaffee/i,
      ],
    ];
    for (const [body, expected] of tests) {
      const translation = await result(await post("/api/translate", body));
      assert.ok(
        expected.test(translation.translatedText) &&
          Object.keys(translation).length === 1,
        "Translation meaning or contract mismatch",
      );
    }
    return { directions: ["de-tr", "tr-de"], model };
  });
  await verify("feedback", async () => {
    const activity = bank.items.find(
      (x) => x.kind === "open_feedback" && x.objective_code === "R19-O-001",
    );
    assert.ok(activity);
    const state = () =>
      session.db
        .from("user_objective_state")
        .select("objective_id,mastery_score,last_attempt_at,next_review_at")
        .eq("user_id", session.userId)
        .eq("objective_id", activity.objective_id);
    const before = await state();
    assert.ok(!before.error, "Cannot measure learner state before feedback");
    const response = "Heute ich lerne Deutsch.";
    const body = {
      editionId,
      exerciseCode: activity.code,
      contentHash: activity.content_sha256,
      response,
      confidence: 2,
      requestId: randomUUID(),
      retryOf: null,
    };
    const start = Date.now();
    const initial = await post("/api/r19/practice/open", body);
    const savedMs = Date.now() - start;
    let feedback = await result(initial, initial.status === 202 ? 202 : 200);
    assert.ok(feedback.saved && Number.isSafeInteger(feedback.attemptId));
    const attemptId = feedback.attemptId;
    const pollPath = "/api/r19/practice/open?attemptId=" + attemptId;
    while (feedback.pending && !feedback.retryable && Date.now() - start < 65000) {
      await pause(1500);
      feedback = await result(await get(pollPath));
      assert.equal(feedback.attemptId, attemptId);
    }
    const readyMs = Date.now() - start;
    assert.ok(
      feedback.saved &&
        !feedback.pending &&
        feedback.feedback?.summaryTr &&
        !("score" in feedback),
      "Feedback is missing, pending or incorrectly scored",
    );
    assert.match(
      feedback.feedback.correctedText ?? "",
      /Heute lerne ich Deutsch/i,
      "Expected word order correction missing",
    );
    assert.ok(
      feedback.feedback.errors.length &&
        feedback.feedback.errors.every(
          (e) => e.excerpt.trim() && response.includes(e.excerpt),
        ),
      "Error evidence is absent or not from the submitted words",
    );
    const repeat = await result(await post("/api/r19/practice/open", body));
    assert.deepEqual(
      repeat,
      feedback,
      "Open feedback did not replay the original attempt",
    );
    const stored = await session.db
      .from("exercise_attempts")
      .select("grading_status,score,model_provider,model_name,grading_feedback")
      .eq("id", feedback.attemptId)
      .single();
    assert.ok(
      !stored.error &&
        stored.data?.grading_status === "graded" &&
        stored.data.score === null &&
        stored.data.model_provider === provider &&
        stored.data.model_name === model &&
        stored.data.grading_feedback.assessmentDimension ===
          "formative_response",
      "Attempt is not recorded as Gemini formative feedback",
    );
    const after = await state();
    assert.ok(!after.error, "Cannot measure learner state after feedback");
    assert.deepEqual(
      after.data,
      before.data,
      "Formative feedback changed measured state",
    );
    return {
      provider,
      model,
      attemptId: feedback.attemptId,
      idempotent: true,
      formativeOnly: true,
      savedMs,
      readyMs,
    };
  });
  for (const [locale, text] of [
    ["de-DE", "Heute beginnt der Kurs um neun."],
    ["tr-TR", "Kurs bugün saat dokuzda başlıyor."],
  ]) {
    await verify(locale, async () => {
      const body = { ...audio, locale, text };
      const value = await result(await post("/api/r19/audio", body));
      assert.ok(
        value.mimeType === "audio/wav" &&
          value.expiresIn === 600 &&
          /^[0-9a-f]{64}$/.test(value.assetId),
        "Invalid audio contract",
      );
      const signed = new URL(value.audioUrl);
      assert.ok(
        signed.origin === "https://ivhuyfuzatwaptukcuck.supabase.co" &&
          signed.pathname.includes("/object/sign/audio-private/") &&
          signed.searchParams.has("token"),
        "Audio is not signed by the isolated private bucket",
      );
      const response = await fetch(signed, {
        signal: AbortSignal.timeout(15000),
        redirect: "error",
      });
      assert.equal(response.status, 200, "Signed audio unavailable");
      const wave = Buffer.from(await response.arrayBuffer());
      assert.ok(
        wave.length > 44 &&
          wave.toString("ascii", 0, 4) === "RIFF" &&
          wave.toString("ascii", 8, 12) === "WAVE" &&
          wave.readUInt16LE(20) === 1 &&
          wave.readUInt32LE(24) === 24000 &&
          wave.readUInt32LE(40) === wave.length - 44,
        "Not a complete PCM WAV",
      );
      const raw = new URL(signed);
      raw.pathname = raw.pathname.replace("/object/sign/", "/object/public/");
      raw.search = "";
      const anonymous = await fetch(raw, {
        signal: AbortSignal.timeout(10000),
      });
      assert.ok(!anonymous.ok, "Private audio object is public");
      await anonymous.body?.cancel();
      const repeat = await result(await post("/api/r19/audio", body));
      assert.equal(
        repeat.assetId,
        value.assetId,
        "Audio cache key did not replay",
      );
      const metadata = await session.admin
        .from("audio_assets")
        .select("provider,locale,byte_length")
        .eq("asset_id", value.assetId)
        .single();
      assert.ok(
        !metadata.error &&
          metadata.data?.provider === provider &&
          metadata.data.locale === locale &&
          metadata.data.byte_length === wave.length,
        "Audio metadata is not Gemini or does not match its WAV",
      );
      return {
        model,
        locale,
        bytes: wave.length,
        private: true,
        cacheReplay: true,
      };
    });
  }
  await verify("source-guard", async () => {
    const wrong = await result(
      await post("/api/r19/audio", {
        ...audio,
        locale: "de-DE",
        text: "Dieser Satz steht nicht an dieser Stelle.",
      }),
      400,
    );
    assert.equal(wrong.code, "SOURCE_TEXT_REQUIRED");
    const stale = await result(
      await post("/api/tutor", {
        editionId: randomUUID(),
        topicCode,
        mode: "chat",
        message: "Alt sürüm testi.",
        requestId: randomUUID(),
      }),
      409,
    );
    assert.equal(stale.code, "MATERIAL_CHANGED");
    return { invalidAudioSource: true, oldEditionDenied: true };
  });
} finally {
  await session.signOut();
  const status =
    entries.length && entries.every((x) => x.status === "PASS")
      ? "PASS"
      : "FAIL";
  const suffix = selection
    ? "_" + selection.join("_").replace(/[^a-zA-Z0-9_-]/g, "")
    : "";
  await writeFile(
    `${dir}/hosted_gemini_${pages ? "pages" : "vercel"}${suffix}.json`,
    JSON.stringify(
      {
        scope:
          "Real Preview Auth and hosted HTTP; synthetic work; no browser playback or Production claim",
        status,
        origin,
        editionId,
        entries,
      },
      null,
      2,
    ) + "\n",
  );
  if (status !== "PASS") process.exitCode = 1;
}
