import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { previewSession } from "./r19-hosted-session.mjs";

const dir = "artifacts/r19/P16/";
const json = async (f) => JSON.parse(await readFile(f, "utf8"));
const [inspect, r2, release, corpus] = await Promise.all([
  json(dir + "preview_inspect.json"),
  json(dir + "r2-preview.json"),
  json("content/r19/release.json"),
  json("content/r19/corpus.json"),
]);
assert.equal(inspect.target, "preview");
assert.equal(inspect.readyState, "READY");
assert.match(
  inspect.url,
  /^deutscher-kater-[a-z0-9-]+-mert-ks-projects\.vercel\.app$/,
);
assert.equal(r2.status, "PASS");
const origin = "https://" + inspect.url;
const login = await fetch(origin + "/login", {
  redirect: "manual",
  signal: AbortSignal.timeout(18000),
});
assert.equal(login.status, 200);
assert.ok(login.headers.get("content-security-policy")?.includes(r2.origin));
assert.ok(
  login.headers
    .get("content-security-policy")
    ?.includes("ivhuyfuzatwaptukcuck.supabase.co"),
);
const b = await chromium.launch({
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  args: ["--mute-audio"],
});
const learner = await previewSession();
const tutorUser = await previewSession("kardelen");
const proof = {
  status: "RUNNING",
  deployment: inspect.id,
  alignment: [],
  audio: [],
  tutor: [],
};
let fixture;
async function context(session) {
  const c = await b.newContext({
    viewport: { width: 1440, height: 910 },
    colorScheme: "dark",
    reducedMotion: "reduce",
  });
  await c.addCookies(
    session.cookies().map(({ name, value }) => ({
      name,
      value,
      url: origin + "/",
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
    })),
  );
  return c;
}
try {
  const c = await context(learner);
  const page = await c.newPage();
  const first = corpus.topics.find((t) => t.code === "R19-T-001");
  const longer = [...corpus.topics].sort(
    (x, y) => y.title.length - x.title.length,
  )[0];
  for (const [code, width] of [
    [first.code, 1440],
    [first.code, 768],
    [first.code, 390],
    [longer.code, 320],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(origin + "/learn/" + code);
    await expect(
      page.getByRole("button", { name: "Dersi dinle", exact: true }),
    ).toBeVisible();
    const alignment = await page.evaluate(() => {
      const mast = document.querySelector(".r19-lesson-masthead");
      const title = mast.querySelector("h1").getBoundingClientRect();
      const button = mast
        .querySelector(".r19-narration-start")
        .getBoundingClientRect();
      const a = mast.querySelector("audio");
      return {
        title: [title.left, title.right, title.top, title.bottom],
        button: [button.left, button.right, button.top, button.height],
        w: document.documentElement.scrollWidth,
        idle: a.paused && !a.getAttribute("src"),
      };
    });
    assert.ok(
      alignment.idle &&
        alignment.w === width &&
        alignment.button[0] >= alignment.title[1] &&
        alignment.button[2] >= alignment.title[2] - 1 &&
        alignment.button[2] <= alignment.title[3] &&
        alignment.button[3] >= 44,
      JSON.stringify({ code, width, alignment }),
    );
    proof.alignment.push({ code, width, sideBySide: true, idle: true });
    if (width === 1440 || width === 390)
      await page.screenshot({ path: dir + "lesson-" + width + ".png" });
  }
  await page.setViewportSize({ width: 390, height: 850 });
  for (const [code, source] of [
    ["R19-T-001", "r2"],
    ["R19-T-032", "r2"],
    ["R19-T-156", "fallback"],
  ]) {
    await page.goto(origin + "/learn/" + code);
    const button = page.getByRole("button", {
      name: "Dersi dinle",
      exact: true,
    });
    let requests = 0;
    const listener = (r) => {
      if (
        new URL(r.url()).pathname === "/api/r19/narration" &&
        r.method() === "POST"
      )
        requests++;
    };
    page.on("request", listener);
    const manifest = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api/r19/narration" &&
        r.request().method() === "POST",
    );
    await button.click();
    const response = await manifest;
    assert.equal(response.status(), 200);
    const data = await response.json();
    if (source === "r2") {
      assert.equal(new URL(data.audioUrl).origin, r2.origin);
      assert.equal(data.mimeType, "audio/mpeg");
    } else assert.ok(data.partCount > 0);
    const audio = page.getByLabel("Sesli ders oynatıcısı", { exact: true });
    await expect(audio).toBeVisible({ timeout: 115000 });
    await page.waitForFunction(
      () => {
        const a = document.querySelector(".r19-narration-player");
        return a && Number.isFinite(a.duration) && a.duration > 5;
      },
      {},
      { timeout: 20000 },
    );
    const playback = await audio.evaluate((a) => ({
      duration: a.duration,
      oneFile: a.currentSrc.startsWith("blob:")
        ? "blob"
        : new URL(a.currentSrc).origin,
    }));
    assert.equal(playback.oneFile, source === "r2" ? r2.origin : "blob");
    if (source === "r2") assert.equal(requests, 1);
    await page.waitForFunction(
      () => document.querySelector(".r19-narration-player")?.currentTime > 0.1,
      {},
      { timeout: 8000 },
    );
    await page
      .getByRole("button", { name: "Sesli dersi kapat", exact: true })
      .click();
    await expect(button).toBeFocused();
    proof.audio.push({
      code,
      source,
      durationSeconds: Math.round(playback.duration),
      requests,
    });
    console.log("Muted full track verified", code, source);
    page.off("request", listener);
  }
  await c.close();

  const edition = release.edition_id;
  const baseline = await learner.admin
    .from("tutor_threads")
    .select("id,user_id")
    .eq("material_edition_id", edition);
  assert.equal(baseline.error, null);
  assert.equal(
    baseline.data.filter((row) => row.user_id === tutorUser.userId).length,
    0,
    "Only an empty Preview member can receive this fixture",
  );
  const question =
    "Bugün ile başlayan Almanca cümlede özne neden fiilden sonra geliyor?";
  const answer =
    "Almancada ana cümlenin **çekimli fiili ikinci sırada** durur. İlk sırayı bir zaman ifadesi aldığında özne fiilin arkasına geçer.\n\n*Heute lerne ich Deutsch.* — Bugün Almanca öğreniyorum.\n\nBurada **Heute** birinci öğe, **lerne** ikinci öğedir. **Ich** ise çekimli fiilden sonra gelir.";
  const requestId = randomUUID();
  const refs = [{ topic_code: first.code, node_id: first.nodes[0].id }];
  const fixtureResult = await learner.admin.rpc("r19_begin_tutor_turn", {
    p_user_id: tutorUser.userId,
    p_edition_id: edition,
    p_thread_id: null,
    p_request_id: requestId,
    p_message: question,
    p_topic_code: first.code,
    p_source_refs: refs,
  });
  assert.equal(fixtureResult.error, null, "Preview thread seed");
  fixture = fixtureResult.data;
  const reply = await learner.admin.rpc("r19_finish_tutor_turn", {
    p_user_id: tutorUser.userId,
    p_edition_id: edition,
    p_thread_id: fixture,
    p_request_id: requestId,
    p_message: answer,
    p_source_refs: refs,
    p_provider: "gemini-live",
    p_model: "gemini-3.8-live",
  });
  assert.equal(reply.error, null, "Preview answer seed");
  const tc = await context(tutorUser);
  const tutor = await tc.newPage();
  for (const width of [1440, 768, 390, 320]) {
    await tutor.setViewportSize({ width, height: 900 });
    await tutor.goto(origin + "/tutor?topic=" + first.code);
    await expect(tutor.getByText(question, { exact: true })).toBeVisible();
    await expect(
      tutor.getByText("çekimli fiili ikinci sırada", { exact: true }),
    ).toBeVisible();
    const geometry = await tutor.evaluate(() => {
      const rail = document
        .querySelector(".r19-tutor-toolbar")
        .getBoundingClientRect();
      const chat = document
        .querySelector(".r19-tutor-session")
        .getBoundingClientRect();
      const send = document
        .querySelector(".r19-tutor .composer button")
        .getBoundingClientRect();
      return {
        rail: [rail.left, rail.top, rail.bottom],
        chat: [chat.left, chat.right, chat.top],
        w: document.documentElement.scrollWidth,
        send: send.height,
      };
    });
    assert.equal(geometry.w, width);
    if (width > 900) assert.ok(geometry.rail[0] > geometry.chat[1]);
    else assert.ok(geometry.rail[2] <= geometry.chat[2]);
    assert.ok(geometry.send >= 44);
    proof.tutor.push({
      width,
      layout: width > 900 ? "side rail" : "stacked",
      composer: true,
    });
    if (width === 1440 || width === 390)
      await tutor.screenshot({ path: dir + "tutor-" + width + ".png" });
  }
  await tutor
    .getByRole("button", { name: "Sohbet geçmişini temizle", exact: true })
    .click();
  const dialog = tutor.getByRole("dialog", {
    name: "Sohbet geçmişi silinsin mi?",
  });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Vazgeç", exact: true }).click();
  await expect(tutor.getByText(question, { exact: true })).toBeVisible();
  await tutor.getByRole("button", { name: /Konu seç:/ }).click();
  await expect(tutor.getByPlaceholder("Konu ara")).toBeFocused();
  await tutor.getByPlaceholder("Konu ara").fill("V2");
  await expect(
    tutor.getByRole("option", { name: /çekimli fiilin yeri/ }).first(),
  ).toBeVisible();
  await tc.close();
  proof.status = "PASS";
  await writeFile(
    dir + "preview-acceptance.json",
    JSON.stringify(proof, null, 2) + "\n",
  );
  console.log(JSON.stringify(proof));
} finally {
  if (fixture)
    await learner.admin
      .from("tutor_threads")
      .delete()
      .eq("id", fixture)
      .eq("user_id", tutorUser.userId);
  await b.close();
  await Promise.allSettled([learner.signOut(), tutorUser.signOut()]);
}
