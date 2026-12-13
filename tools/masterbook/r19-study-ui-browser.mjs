import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { previewSession } from "./r19-hosted-session.mjs";

const baseline = process.argv.includes("--baseline");
const local = process.argv.includes("--local");
const desktopDarkOnly = process.argv.includes("--desktop-dark-only");
assert.ok(!(local && baseline));
const folder = "artifacts/r19/P8";
const projectRef = "ivhuyfuzatwaptukcuck";
const ready =
  baseline || local
    ? null
    : JSON.parse(await readFile(folder + "/preview_inspect.json", "utf8"));
if (ready) {
  assert.equal(ready.readyState, "READY");
  assert.ok(
    ready.target === "preview" || ready.target === null,
    "Expected Preview, not Production",
  );
  assert.match(
    ready.url,
    /^deutscher-kater-[a-z0-9-]+-mert-ks-projects\.vercel\.app$/,
  );
}
const origin = local
  ? "http://127.0.0.1:3199"
  : "https://" +
    (ready?.url ?? "deutscher-kater-n7wbl4vvi-mert-ks-projects.vercel.app");
const publicResponse = await fetch(origin + "/login", { redirect: "manual" });
assert.equal(publicResponse.status, 200);
assert.ok(
  publicResponse.headers
    .get("content-security-policy")
    ?.includes("https://" + projectRef + ".supabase.co"),
  "Preview database binding is required before sending a session",
);
await mkdir(folder, { recursive: true });
const session = await previewSession();
const browser = await chromium.launch({ headless: true });
const checks = [];
const desktop = [1440, 960, "dark"];
const mobile = [390, 844, "light"];

try {
  for (const [width, height, theme] of desktopDarkOnly
    ? [desktop]
    : baseline || local
      ? [desktop, mobile]
      : [
          desktop,
          [1440, 960, "light"],
          [768, 1024, "dark"],
          mobile,
          [320, 800, "dark"],
        ]) {
    const context = await browser.newContext({
      viewport: { width, height },
      reducedMotion: "reduce",
    });
    await context.addInitScript(
      (value) => localStorage.setItem("theme", value),
      theme,
    );
    await context.addCookies(
      session.cookies().map(({ name, value }) => ({
        name,
        value,
        url: origin + "/",
        httpOnly: true,
        sameSite: "Lax",
        secure: !local,
      })),
    );
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const browserErrors = [];
    page.on("pageerror", (error) => browserErrors.push(error.name));
    const go = async (path, marker) => {
      const response = await page.goto(origin + path, {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
      assert.equal(response?.status(), 200, path);
      assert.equal(new URL(page.url()).pathname, path.split("?")[0]);
      await expect(marker ?? page.locator("main h1")).toBeVisible();
      await expect(page.locator("html")).toHaveClass(
        new RegExp("\\b" + theme + "\\b"),
      );
      const bounds = await page.evaluate(() => ({
        width: innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        outliers: [
          ...document.querySelectorAll(
            "main h1, main .study-continue, .topbar > .row, .r19-diagram, .r19-table",
          ),
        ].filter((el) => {
          const b = el.getBoundingClientRect();
          return b.left < -1 || b.right > innerWidth + 1;
        }).length,
      }));
      assert.ok(
        bounds.scrollWidth <= bounds.width + 1 && bounds.outliers === 0,
        path + " overflow",
      );
    };
    try {
      await go("/");
      await page.screenshot({
        path:
          folder +
          `/${baseline ? "before" : local ? "draft" : "after"}-${width}-${theme}.png`,
      });
      if (!baseline) {
        await expect(
          page.getByRole("heading", { name: "Genel bakış", exact: true }),
        ).toBeVisible();
        await expect(page.locator(".sidebar")).not.toContainText(
          /Mert|Kardelen|Preview/i,
        );
        const next = page.locator(".study-continue a.button:visible");
        await expect(next).toHaveCount(1);
        await expect(next).toHaveAttribute(
          "href",
          /^\/(?:learn\/R19-T-\d+|curriculum)$/,
        );
        await expect(
          page.getByRole("combobox", { name: "Görünüm teması" }),
        ).toHaveValue(theme);
        assert.deepEqual(
          (
            await new AxeBuilder({ page })
              .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
              .analyze()
          ).violations.map((v) => ({
            id: v.id,
            nodes: v.nodes.map((n) => n.target),
          })),
          [],
        );
        await page.getByRole("button", { name: "Aramayı aç" }).click();
        await page
          .getByRole("combobox", { name: "Konu ve sayfa ara" })
          .fill("Dativ");
        await expect(
          page.locator('[cmdk-item][data-value^="topic:"]').first(),
        ).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(
          page.getByRole("button", { name: "Aramayı aç" }),
        ).toBeFocused();
        await page.getByRole("button", { name: "Çeviriyi aç" }).click();
        const translator = page.getByRole("dialog", { name: "Çeviri" });
        await expect(translator).toBeVisible();
        await translator
          .getByRole("button", { name: "Dilleri değiştir" })
          .click();
        await expect(
          translator.getByLabel("Almanca metin", { exact: true }),
        ).toBeVisible();
        await page.keyboard.press("Escape");
        if (width <= 760) {
          await page.getByRole("button", { name: "Menüyü aç" }).click();
          const menu = page.getByRole("dialog", { name: "Gezinme" });
          await expect(
            menu.getByRole("link", { name: "Kitap", exact: true }),
          ).toBeVisible();
          await page.keyboard.press("Escape");
        }
        await go("/curriculum", page.locator(".r19-catalog"));
        await expect(
          page.locator('.r19-chapter a[href^="/learn/"]'),
        ).toHaveCount(183);
        await go("/learn/R19-T-001", page.locator(".r19-diagram").first());
        if (width === 1440 && theme === "light")
          await page.screenshot({
            path: folder + "/after-lesson-1440-light.png",
          });
        await page
          .locator('[data-r19-source="r19-t001-n002"]')
          .evaluate((node) => {
            const phrase = "Heute beginnt der Kurs um neun.";
            const walker = document.createTreeWalker(
              node,
              NodeFilter.SHOW_TEXT,
            );
            for (let part = walker.nextNode(); part; part = walker.nextNode()) {
              const start = part.textContent.indexOf(phrase);
              if (start < 0) continue;
              const range = document.createRange();
              range.setStart(part, start);
              range.setEnd(part, start + phrase.length);
              const selection = getSelection();
              selection.removeAllRanges();
              selection.addRange(range);
              document.dispatchEvent(new Event("selectionchange"));
              return;
            }
            throw Error("R19 sample unavailable");
          });
        await expect(
          page.getByRole("button", { name: "Almanca dinle" }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Türkçe dinle" }),
        ).toBeVisible();
        await go("/learn/R19-T-032", page.locator(".r19-table").first());
        await page.locator(".r19-table").first().focus();
        await expect(page.locator(".r19-table").first()).toBeFocused();
        if (width === 390 || (width === 1440 && theme === "dark")) {
          await go("/today");
          await go("/progress");
          await go(
            "/practice",
            page.getByRole("heading", { name: "Alıştırmalar", exact: true }),
          );
          const chapters = page.locator('main a[href^="/practice?chapter="]');
          await expect(chapters).toHaveCount(16);
          await expect(
            page.locator('main a[href^="/practice?goal="]'),
          ).toHaveCount(0);
          if (!local)
            await page.screenshot({
              path: folder + `/after-practice-${width}-${theme}.png`,
            });
          await chapters.first().click();
          await expect(page).toHaveURL(/\/practice\?chapter=/);
          const firstTopic = page.locator(
            'main a[href="/practice?topic=R19-T-001"]',
          );
          await expect(firstTopic).toBeVisible();
          await firstTopic.click();
          const firstGoal = page.locator(
            'main a[href="/practice?goal=R19-O-001&topic=R19-T-001"]',
          );
          await expect(firstGoal).toBeVisible();
          await firstGoal.click();
          await expect(page.locator(".r19-activity").first()).toBeVisible();
          await expect(
            page.locator(
              'nav[aria-label="Alıştırma yolu"] a[href="/practice?topic=R19-T-001"]',
            ),
          ).toBeVisible();
          await go("/practice");
          const practiceSearch = page.getByRole("searchbox", {
            name: "Alıştırmalarda ara",
          });
          await practiceSearch.fill("Dativ");
          await practiceSearch.press("Enter");
          await expect(
            page.getByRole("heading", { name: "Arama sonuçları" }),
          ).toBeVisible();
          const matches = page.locator('main a[href^="/practice?goal=R19-O-"]');
          await expect(matches.first()).toBeVisible();
          const targetLinks = await matches.evaluateAll((links) =>
            links.map((a) => a.getAttribute("href").split("&")[0]),
          );
          assert.ok(
            targetLinks.length <= 24 &&
              new Set(targetLinks).size === targetLinks.length,
          );
          await go("/practice?goal=R19-O-001");
          await expect(page.locator(".r19-activity").first()).toBeVisible();
          await go("/tutor");
          await go("/errors");
          await go("/settings");
          await go("/login");
          await expect(page.getByLabel("E-posta")).toBeVisible();
          await expect(page.getByLabel("Parola")).toBeVisible();
          assert.deepEqual(
            (
              await new AxeBuilder({ page })
                .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
                .analyze()
            ).violations.map((v) => v.id),
            [],
          );
        }
      }
      assert.deepEqual(browserErrors, []);
      checks.push({ width, height, theme, status: "PASS" });
    } catch (error) {
      checks.push({
        width,
        height,
        theme,
        status: "FAIL",
        reason: String(error.message).split("\n").slice(0, 12).join("\n"),
      });
    } finally {
      await context.close();
    }
    console.log(JSON.stringify(checks.at(-1)));
  }
} finally {
  await browser.close();
  await session.signOut();
  const status =
    checks.length && checks.every((item) => item.status === "PASS")
      ? "PASS"
      : "FAIL";
  await writeFile(
    folder +
      `/${baseline ? "baseline" : local ? "local-browser" : desktopDarkOnly ? "preview-browser-1440-dark" : "preview-browser"}.json`,
    JSON.stringify(
      {
        scope:
          "Isolated Preview Auth, Chromium layout and keyboard checks; no submitted exercises, tutor requests, or audio playback",
        origin,
        deployment: ready?.id,
        status,
        checks,
      },
      null,
      2,
    ) + "\n",
  );
  if (status !== "PASS") process.exitCode = 1;
}
