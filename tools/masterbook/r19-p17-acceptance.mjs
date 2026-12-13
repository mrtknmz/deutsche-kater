import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { previewSession } from "./r19-hosted-session.mjs";

const dir = "artifacts/r19/P17/";
const local = process.argv.includes("--local");
const read = async (name) =>
  JSON.parse(await readFile(dir + name + ".json", "utf8"));
const inspect = local ? null : await read("preview_inspect");
if (inspect) {
  assert.equal(inspect.readyState, "READY");
  assert.equal(inspect.target, "preview");
  assert.match(
    inspect.url,
    /^deutscher-kater-[a-z0-9-]+-mert-ks-projects\.vercel\.app$/,
  );
}
const origin = inspect ? "https://" + inspect.url : "http://127.0.0.1:3185";
const browser = await chromium.launch({
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  args: ["--mute-audio"],
});
const proof = {
  status: "RUNNING",
  deployment: inspect?.id ?? "local",
  login: [],
  audio: [],
};
let learner;
try {
  for (const colorScheme of ["light", "dark"]) {
    const guest = await browser.newContext({
      colorScheme,
      reducedMotion: "reduce",
    });
    await guest.addInitScript(
      (theme) => localStorage.setItem("theme", theme),
      colorScheme,
    );
    const asset = await guest.request.get(origin + "/login-yanki.svg", {
      maxRedirects: 0,
    });
    assert.equal(asset.status(), 200);
    assert.match(asset.headers()["content-type"], /image\/svg\+xml/u);
    const page = await guest.newPage();
    for (const [width, height] of [
      [1440, 900],
      [768, 850],
      [390, 780],
      [320, 568],
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto(origin + "/login");
      await expect(
        page.getByRole("heading", { name: "Deutscher Kater", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Giriş yap", exact: true }),
      ).toHaveCount(0);
      const submit = page.getByRole("button", { name: "Giriş", exact: true });
      await expect(submit).toBeEnabled();
      const layout = await page.evaluate(() => {
        const art = document.querySelector("main > div[aria-hidden=true]");
        const form = document.querySelector("main form");
        const b = art.getBoundingClientRect();
        const f = form.getBoundingClientRect();
        const l = document.querySelector("main h1").getBoundingClientRect();
        const button = form.querySelector("button");
        const s = button.getBoundingClientRect();
        const appearance = getComputedStyle(button);
        return {
          art: [b.top, b.bottom, b.right],
          form: [f.left, f.top, f.bottom, f.width],
          logo: [l.left, l.bottom],
          submit: [s.width, s.height],
          svg: getComputedStyle(art).backgroundImage.includes(
            "login-yanki.svg",
          ),
          arrow: button.querySelectorAll("svg[aria-hidden=true]").length === 1,
          brass: appearance.backgroundImage.startsWith("linear-gradient"),
          radius: appearance.borderRadius,
          bodyWidth: document.documentElement.scrollWidth,
          dark: document.documentElement.classList.contains("dark"),
        };
      });
      assert.equal(layout.dark, colorScheme === "dark");
      assert.ok(layout.svg && layout.arrow && layout.brass);
      assert.equal(layout.radius, "8px");
      assert.equal(layout.bodyWidth, width);
      assert.ok(
        layout.art[0] === 0 &&
          layout.art[1] === height &&
          layout.art[2] < layout.form[0],
      );
      assert.ok(layout.form[2] <= height && layout.logo[1] < layout.form[1]);
      assert.ok(Math.abs(layout.form[0] - layout.logo[0]) < 1);
      assert.ok(
        layout.submit[0] >= 62 &&
          layout.submit[0] <= 105 &&
          layout.submit[1] >= 44,
      );
      proof.login.push({
        width,
        height,
        colorScheme,
        fullHeight: true,
        compact: true,
      });
      if ([1440, 390].includes(width)) {
        await page.screenshot({
          path:
            dir +
            (local ? "local-" : "") +
            "yanki-" +
            colorScheme +
            "-" +
            width +
            ".png",
        });
      }
    }
    await guest.close();
  }

  if (!local) {
    const r2 = await read("r2-live");
    assert.equal(r2.status, "PASS");
    learner = await previewSession();
    const signedIn = await browser.newContext({
      viewport: { width: 390, height: 850 },
      colorScheme: "dark",
      reducedMotion: "reduce",
    });
    await signedIn.addCookies(
      learner.cookies().map(({ name, value }) => ({
        name,
        value,
        url: origin + "/",
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      })),
    );
    const page = await signedIn.newPage();
    for (const [code, ready] of [
      ["R19-T-001", true],
      ["R19-T-032", true],
      ["R19-T-156", false],
    ]) {
      await page.goto(origin + "/learn/" + code);
      const button = page.getByRole("button", {
        name: "Dersi dinle",
        exact: true,
      });
      await expect(button).toBeVisible();
      assert.equal(
        await button.evaluate((b) => getComputedStyle(b).borderRadius),
        "8px",
      );
      const manifest = page.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === "/api/r19/narration",
      );
      await button.click();
      const response = await manifest;
      assert.equal(response.status(), 200);
      const data = await response.json();
      if (ready) {
        const match = r2.recordings.find((item) => item.code === code);
        assert.ok(
          match &&
            data.assetId === match.assetId &&
            data.mimeType === "audio/mpeg",
          "Current R2 recording identity",
        );
        assert.equal(new URL(data.audioUrl).origin, r2.origin);
        const streamed = await fetch(data.audioUrl, {
          signal: AbortSignal.timeout(15000),
          redirect: "error",
        });
        assert.equal(streamed.status, 200);
        const bytes = Buffer.from(await streamed.arrayBuffer());
        assert.equal(
          createHash("sha256").update(bytes).digest("hex"),
          match.sha256,
        );
      } else assert.ok(data.partCount > 0);
      const audio = page.getByLabel("Sesli ders oynatıcısı", { exact: true });
      await expect(audio).toBeVisible({ timeout: 120000 });
      await page.waitForFunction(
        () => {
          const a = document.querySelector(".r19-narration-player");
          return a && Number.isFinite(a.duration) && a.currentTime > 0.1;
        },
        {},
        { timeout: 17000 },
      );
      const playback = await audio.evaluate((a) => ({
        seconds: Math.round(a.duration),
        format: a.currentSrc.startsWith("blob:") ? "wav" : "mp3",
      }));
      assert.equal(playback.format, ready ? "mp3" : "wav");
      assert.ok(playback.seconds > (ready ? 120 : 10));
      await page
        .getByRole("button", { name: "Sesli dersi kapat", exact: true })
        .click();
      await expect(button).toBeFocused();
      proof.audio.push({ code, source: ready ? "r2" : "live", ...playback });
      console.log(
        "Actual lesson playback",
        code,
        playback.format,
        playback.seconds,
      );
    }
    await signedIn.close();
  }
  proof.status = "PASS";
  await writeFile(
    dir + (local ? "local-visual.json" : "preview-acceptance.json"),
    JSON.stringify(proof, null, 2) + "\n",
  );
  console.log(JSON.stringify(proof));
} finally {
  await browser.close();
  if (learner) await learner.signOut();
}
