// Real published Preview with an isolated Playwright context and actual Supabase cookies.
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { previewSession } from "./r19-hosted-session.mjs";

const pages = process.argv.includes("--pages");
const playbackOnly = process.argv.includes("--playback");
const widthOnly = Number(
  process.argv.find((arg) => arg.startsWith("--width="))?.slice(8) ?? 0,
);
const folder = `artifacts/r19/P6/browser-${pages ? "pages" : "vercel"}`;
const ready = JSON.parse(
  await readFile("artifacts/r19/P6/vercel_preview_gemini_inspect.json", "utf8"),
);
assert.equal(ready.readyState, "READY");
assert.equal(ready.target, "preview");
const origin = pages
  ? "https://r19-acceptance.deutscher-kater.pages.dev"
  : `https://${ready.url}`;
assert.match(
  origin,
  /^https:\/\/(?:deutscher-kater-[a-z0-9-]+\.vercel\.app|r19-acceptance\.deutscher-kater\.pages\.dev)$/,
);
const user = await previewSession();
const browser = await chromium.launch({ headless: true });
const entries = [];
await mkdir(folder, { recursive: true });
try {
  const widths = playbackOnly
    ? [768]
    : widthOnly
      ? [widthOnly]
      : [360, 768, 1440];
  await Promise.all(
    widths.map(async (width) => {
      const context = await browser.newContext({
        viewport: { width, height: 1020 },
        reducedMotion: "reduce",
      });
      await context.addCookies(
        user.cookies().map(({ name, value }) => ({
          name,
          value,
          url: origin + "/",
          httpOnly: true,
          sameSite: "Lax",
          secure: true,
        })),
      );
      const page = await context.newPage();
      page.setDefaultTimeout(16000);
      let clientErrors = 0;
      page.on("pageerror", () => clientErrors++);
      const goto = async (path) => {
        const response = await page.goto(origin + path, {
          waitUntil: "domcontentloaded",
          timeout: 35000,
        });
        assert.equal(
          response?.status(),
          200,
          `${path} HTTP ${response?.status()}`,
        );
        assert.ok(!page.url().includes("/login"), "Browser Auth redirected");
        await page.locator("main h1").first().waitFor({ state: "visible" });
      };
      const check = async (name, run) => {
        const start = clientErrors;
        try {
          const evidence = await run();
          assert.equal(clientErrors, start, "Client-side exception");
          entries.push({ width, name, status: "PASS", ...evidence });
        } catch (error) {
          entries.push({
            width,
            name,
            status: "FAIL",
            reason:
              error instanceof assert.AssertionError
                ? String(error.message).split("\n")[0].slice(0, 160)
                : error?.name || "ERROR",
          });
        }
        console.log(JSON.stringify(entries.at(-1)));
      };
      try {
        if (playbackOnly) {
          for (const [locale, text, name] of [
            ["de-DE", "Heute beginnt der Kurs um neun.", "Almanca dinle"],
            ["tr-TR", "Kurs bugün saat dokuzda başlıyor.", "Türkçe dinle"],
          ])
            await check(locale, async () => {
              await goto("/learn/R19-T-001");
              await page
                .locator('[data-r19-source="r19-t001-n002"]')
                .evaluate((node, phrase) => {
                  const walker = document.createTreeWalker(
                    node,
                    NodeFilter.SHOW_TEXT,
                  );
                  let part;
                  while ((part = walker.nextNode())) {
                    const at = part.textContent.indexOf(phrase);
                    if (at < 0) continue;
                    const range = document.createRange();
                    range.setStart(part, at);
                    range.setEnd(part, at + phrase.length);
                    const selection = window.getSelection();
                    selection.removeAllRanges();
                    selection.addRange(range);
                    document.dispatchEvent(new Event("selectionchange"));
                    return;
                  }
                  throw Error("Selected source phrase missing");
                }, text);
              const button = page.getByRole("button", { name, exact: true });
              // Re-emit after hydration if the first DOM selection happened before the listener existed.
              await page.waitForFunction(() => {
                document.dispatchEvent(new Event("selectionchange"));
                return document.querySelector(".r19-selection");
              });
              const pending = page.waitForResponse(
                (r) =>
                  r.url().endsWith("/api/r19/audio") &&
                  r.request().method() === "POST",
                { timeout: 130000 },
              );
              await button.click();
              const audio = await pending;
              assert.equal(audio.status(), 200, `Audio HTTP ${audio.status()}`);
              const player = page.locator("audio.audio-player");
              await player.waitFor({ state: "visible" });
              await page.waitForFunction(
                () => {
                  const a = document.querySelector("audio.audio-player");
                  return a && (a.currentTime > 0.12 || a.ended);
                },
                {},
                { timeout: 16000 },
              );
              const duration = await player.evaluate((a) => a.duration);
              assert.ok(
                Number.isFinite(duration) && duration > 0.2,
                "Browser did not decode PCM",
              );
              await page
                .getByRole("button", { name: "Sesi durdur", exact: true })
                .click();
              await player.waitFor({ state: "hidden" });
              assert.equal(
                await player.getAttribute("src"),
                null,
                "Stop retained the former playback source",
              );
              return {
                durationSeconds: Number(duration.toFixed(2)),
                played: true,
                stopped: true,
              };
            });
          return;
        }
        for (const theme of ["light", "dark"])
          await check(theme, async () => {
            const inspected = [];
            for (const [label, path, selector] of [
              ["diagram", "/learn/R19-T-001", ".r19-diagram"],
              ["wide-table", "/learn/R19-T-032", ".r19-table"],
              ["letter", "/learn/R19-T-128", ".r19-book"],
              ["search", "/curriculum", ".r19-catalog"],
            ]) {
              await context.addInitScript(
                (value) => localStorage.setItem("theme", value),
                theme,
              );
              // One init script per theme context run; ensure the latest value on the already loaded origin as well.
              if (page.url().startsWith(origin))
                await page.evaluate(
                  (value) => localStorage.setItem("theme", value),
                  theme,
                );
              await goto(path);
              await page
                .locator(selector)
                .first()
                .waitFor({ state: "visible" });
              await page
                .locator("html." + theme)
                .waitFor({ state: "attached" });
              if (label === "search") {
                const input = page.getByRole("searchbox", {
                  name: "Kitapta ara",
                });
                await input.focus();
                await input.fill("Dativ");
                const result = page
                  .locator('.r19-search-results a[href^="/learn/R19-T-"]')
                  .first();
                await result.waitFor({ state: "visible" });
              }
              const metrics = await page.evaluate(() => ({
                view: innerWidth,
                page: document.documentElement.scrollWidth,
                outerOverflow: [
                  ...document.querySelectorAll(".r19-node,.r19-diagram"),
                ].filter((el) => {
                  const rect = el.getBoundingClientRect();
                  return rect.left < -1 || rect.right > innerWidth + 1;
                }).length,
                scrollableTables: [
                  ...document.querySelectorAll(".r19-table"),
                ].filter((el) => el.scrollWidth > el.clientWidth + 1).length,
              }));
              assert.ok(
                metrics.page <= metrics.view + 1 && !metrics.outerOverflow,
                `Unintended page overflow: ${label}`,
              );
              if (label === "wide-table") {
                const table = page.locator(".r19-table").first();
                await table.focus();
                assert.ok(
                  await table.evaluate((el) => document.activeElement === el),
                  "Table cannot receive keyboard focus",
                );
                assert.ok(
                  await table.evaluate((el) => {
                    if (el.scrollWidth <= el.clientWidth + 1) return true;
                    el.scrollLeft = el.scrollWidth;
                    const success = el.scrollLeft > 0;
                    el.scrollLeft = 0;
                    return success;
                  }),
                  "Overflowing table cannot scroll within its own frame",
                );
              }
              if (label === "diagram" || label === "wide-table") {
                await page.locator(selector).first().scrollIntoViewIfNeeded();
                await page.screenshot({
                  path: `${folder}/${width}-${theme}-${label}.png`,
                });
              }
              inspected.push({
                label,
                scrollableTables: metrics.scrollableTables,
              });
            }
            return { inspected };
          });
      } finally {
        await context.close();
      }
    }),
  );
} finally {
  await browser.close();
  await user.signOut();
  const status =
    entries.length && entries.every((e) => e.status === "PASS")
      ? "PASS"
      : "FAIL";
  await writeFile(
    `${folder}/${playbackOnly ? "playback" : widthOnly ? `layout-${widthOnly}` : "layout"}.json`,
    JSON.stringify(
      {
        scope:
          "Real Next hydration, verified Preview Auth; layout and playback reported separately",
        origin,
        status,
        entries,
      },
      null,
      2,
    ) + "\n",
  );
  if (status !== "PASS") process.exitCode = 1;
}
