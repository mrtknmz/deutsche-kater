import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { previewSession } from "./r19-hosted-session.mjs";

const p19 = process.argv.includes("--p19");
const dir = p19 ? "artifacts/r19/P19/" : "artifacts/r19/P18/";
const profile = p19 ? "r19-narration-v6" : "r19-narration-v5";
const read = async (name) =>
  JSON.parse(await readFile(dir + name + ".json", "utf8"));
const [inspect, r2] = await Promise.all([
  read("preview_inspect"),
  read("r2-live"),
]);
assert.equal(inspect.target, "preview");
assert.equal(inspect.readyState, "READY");
assert.match(
  inspect.url,
  /^deutscher-kater-[a-z0-9-]+-mert-ks-projects\.vercel\.app$/u,
);
assert.equal(r2.status, "PASS");
assert.equal(r2.recordings.length, 2);
const origin = "https://" + inspect.url;
const browser = await chromium.launch({
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  args: ["--mute-audio"],
});
let learner;
try {
  learner = await previewSession();
  const context = await browser.newContext({
    viewport: { width: 390, height: 850 },
    reducedMotion: "reduce",
  });
  await context.addCookies(
    learner.cookies().map(({ name, value }) => ({
      name,
      value,
      url: origin + "/",
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
    })),
  );
  const page = await context.newPage();
  const audio = [];
  const isNarration = (r, part) =>
    r.request().method() === "POST" &&
    new URL(r.url()).pathname === "/api/r19/narration" &&
    (typeof r.request().postDataJSON()?.part === "number") === part;
  for (const code of ["R19-T-001", "R19-T-032", "R19-T-156"]) {
    await page.goto(origin + "/learn/" + code);
    const start = page.getByRole("button", {
      name: "Dersi dinle",
      exact: true,
    });
    await expect(start).toBeVisible();
    const ready = r2.recordings.find((item) => item.code === code);
    const manifest = page.waitForResponse((r) => isNarration(r, false));
    const synthesis = ready
      ? null
      : page
          .waitForResponse((r) => isNarration(r, true), { timeout: 125000 })
          .then(
            (response) => ({ response }),
            (error) => ({ error }),
          );
    await start.click();
    const response = await manifest;
    assert.equal(response.status(), 200);
    const data = await response.json();
    if (ready) {
      assert.equal(ready.profile, profile);
      assert.equal(data.assetId, ready.assetId);
      assert.equal(data.mimeType, "audio/mpeg");
      assert.equal(new URL(data.audioUrl).origin, r2.origin);
      const bytes = await fetch(data.audioUrl, {
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      assert.equal(bytes.status, 200);
      assert.equal(
        createHash("sha256")
          .update(Buffer.from(await bytes.arrayBuffer()))
          .digest("hex"),
        ready.sha256,
      );
    } else {
      assert.ok(data.partCount > 0);
      const part = await synthesis;
      if (part.error) throw Error("No synthesized part");
      assert.equal(part.response.status(), 200);
      const body = await part.response.json();
      assert.equal(body.mimeType, "audio/wav");
      assert.ok(
        new URL(body.audioUrl).pathname.includes("/tts/" + profile + "/"),
        "The on-demand path must use the selected voice profile",
      );
    }
    const player = page.getByLabel("Sesli ders oynatıcısı", { exact: true });
    await expect(player).toBeVisible({ timeout: 125000 });
    await page.waitForFunction(
      () => {
        const node = document.querySelector(".r19-narration-player");
        return node && Number.isFinite(node.duration) && node.currentTime > 0.1;
      },
      {},
      { timeout: 14000 },
    );
    const track = await player.evaluate((a) => ({
      seconds: Math.round(a.duration),
      format: a.currentSrc.startsWith("blob:") ? "wav" : "mp3",
    }));
    assert.equal(track.format, ready ? "mp3" : "wav");
    await page
      .getByRole("button", { name: "Sesli dersi kapat", exact: true })
      .click();
    await expect(start).toBeFocused();
    audio.push({
      code,
      source: ready ? "r2" : "on-demand",
      profile,
      ...track,
    });
    console.log(profile, "browser playback", code, track.seconds, track.format);
  }
  const receipt = { status: "PASS", deployment: inspect.id, audio };
  await writeFile(
    dir + "preview-acceptance.json",
    JSON.stringify(receipt, null, 2) + "\n",
  );
} finally {
  await browser.close();
  if (learner) await learner.signOut();
}
