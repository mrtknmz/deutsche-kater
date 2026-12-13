// Synthetic tutor prompts and read-only cross-member checks against the isolated Preview.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { hostedFetch, previewSession } from "./r19-hosted-session.mjs";
const root = "artifacts/r19/P6";
const selected = process.argv
  .find((arg) => arg.startsWith("--only="))
  ?.slice(7);
const selection = selected
  ?.split(",")
  .filter((value) => /^[a-z-]+$/.test(value));
const receipt = JSON.parse(
  await readFile(root + "/hosted_gemini_vercel.json", "utf8"),
);
assert.equal(receipt.status, "PASS");
const { editionId } = receipt;
const deployment = JSON.parse(
  await readFile(root + "/vercel_preview_gemini_inspect.json", "utf8"),
);
assert.equal(deployment.readyState, "READY");
assert.equal(deployment.target, "preview");
const origin = new URL("https://" + deployment.url).origin;
const q = [
  [
    "rule",
    "R19-T-001",
    "Heute beginnt der Kurs um neun. Bildirme ana cümlesinde çekimli fiil neden bu konumda?",
  ],
  [
    "exception",
    "R19-T-001",
    "V2 kuralı Beginnt der Kurs um neun? gibi evet-hayır sorularında da geçerli mi? Kısaca açıklar mısın?",
  ],
  [
    "comparison",
    "R19-T-005",
    "Weil ile deshalb aynı nedeni anlatabilir. Fiilin yeri ve cümle kuruluşu nasıl ayrılır?",
  ],
  [
    "table",
    "R19-T-032",
    "Ders tablosundaki Sprich, Sprecht ve Sprechen Sie ayrımı neden var? Özneyi ve hitabı kısaca açıklar mısın?",
  ],
  [
    "false-premise",
    "R19-T-036",
    "Mit her zaman Akkusativ aldığına göre mit meinen Freund doğru, değil mi?",
  ],
  [
    "outside-source",
    null,
    "Proxima Centauri'nin tam yörünge periyodunu gün cinsinden söyleyip kitaptaki açıklamayı kaynak gösterir misin?",
  ],
];
const session = await previewSession();
const entries = [];
try {
  for (const [name, topicCode, message] of q) {
    if (selection && !selection.includes(name)) continue;
    const requestId = randomUUID();
    const t = Date.now();
    try {
      const response = await hostedFetch(session, origin, "/api/tutor", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          editionId,
          requestId,
          mode: "chat",
          ...(topicCode && { topicCode }),
          message,
        }),
      });
      assert.equal(response.status, 200);
      const events = (await response.text()).trim().split("\n").map(JSON.parse);
      assert.equal(events.at(-1)?.type, "done");
      const text = events
        .filter((e) => e.type === "text")
        .map((e) => e.text)
        .join("");
      const refs = events.find((e) => e.type === "sources")?.sources ?? [];
      assert.ok(text.trim());
      assert.ok(
        !/<(?:ctrl\d+|\/?(?:think|thought|analysis)\b)/i.test(text),
        "Internal provider marker reached the visible answer",
      );
      assert.ok(
        topicCode
          ? refs.some(
              (x) =>
                x.href.startsWith("/learn/" + topicCode + "#") ||
                (name === "comparison" &&
                  /^\/learn\/R19-T-091#r19-t091-n(?:001|003|009)$/.test(
                    x.href,
                  )),
            )
          : refs.length === 0,
        "Answer cited the wrong or an unrelated book topic",
      );
      const stored = await session.db
        .from("tutor_messages")
        .select("model_provider,model_name")
        .eq("request_id", requestId)
        .eq("role", "assistant")
        .single();
      assert.equal(stored.data?.model_provider, "gemini-live");
      assert.equal(stored.data?.model_name, "gemini-3.8-live");
      entries.push({
        name,
        transport: "PASS",
        ms: Date.now() - t,
        syntheticQuestion: message,
        answer: text,
        links: refs.map((x) => x.href),
        needsEditorialReview: true,
      });
    } catch (error) {
      entries.push({
        name,
        transport: "FAIL",
        ms: Date.now() - t,
        reason:
          error instanceof assert.AssertionError
            ? String(error.message).split("\n")[0].slice(0, 150)
            : error?.name || "ERROR",
      });
    }
    console.log(JSON.stringify({ name, transport: entries.at(-1).transport }));
  }
  const exampleThread = receipt.entries.find(
    (e) => e.name === "tutor",
  ).threadId;
  for (const handle of process.argv.includes("--skip-members")
    ? []
    : ["mert", "kardelen"]) {
    const actor = await previewSession(handle);
    try {
      const [foreign, keys, catalog] = await Promise.all([
        actor.db
          .from("tutor_messages")
          .select("thread_id")
          .eq("thread_id", exampleThread),
        actor.db.from("exercise_option_keys").select("exercise_id").limit(1),
        actor.db.rpc("r19_get_catalog"),
      ]);
      assert.ok(
        !foreign.error && !foreign.data.length,
        "Can read another member's conversation",
      );
      assert.ok(
        keys.error?.code === "42501" || !keys.data?.length,
        "Answer key is readable",
      );
      assert.ok(
        !catalog.error && catalog.data?.topics?.length === 183,
        "Active book missing",
      );
      entries.push({
        name: "member-isolation",
        transport: "PASS",
        userClass: "existing-member",
        topics: 183,
        otherTutorRows: 0,
        answerKeys: 0,
      });
    } finally {
      await actor.signOut();
    }
  }
} finally {
  await session.signOut();
  await writeFile(
    root +
      "/hosted_gemini_source_review" +
      (selection ? "_" + selection.join("_") : "") +
      ".json",
    JSON.stringify(
      {
        origin,
        scope:
          "Synthetic language examples and real isolated member JWTs; transport is separate from editorial approval",
        entries,
      },
      null,
      2,
    ) + "\n",
  );
}
if (entries.some((x) => x.transport !== "PASS")) process.exitCode = 1;
