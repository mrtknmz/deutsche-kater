import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { chromium, expect as assertion } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { hostedFetch, previewSession } from "./r19-hosted-session.mjs";

const p10 = process.argv.includes("--p10");
const folder = "artifacts/r19/" + (p10 ? "P10" : "P9");
const expect = assertion.configure({ timeout: 14000 });
const ready = JSON.parse(
  await readFile(folder + "/preview_inspect.json", "utf8"),
);
assert.equal(ready.readyState, "READY");
assert.ok(ready.target === "preview" || ready.target === null);
assert.match(
  ready.url,
  /^deutscher-kater-[a-z0-9-]+-mert-ks-projects\.vercel\.app$/,
);
const origin = "https://" + ready.url;
const response = await fetch(origin + "/login", {
  redirect: "manual",
  signal: AbortSignal.timeout(25000),
});
assert.equal(response.status, 200);
assert.ok(
  response.headers
    .get("content-security-policy")
    ?.includes("https://ivhuyfuzatwaptukcuck.supabase.co"),
  "Isolated Preview binding",
);
const result = {
  target: "isolated Vercel Preview",
  deployment: ready.id,
  origin,
  status: "RUNNING",
  widths: [],
};
const save = (name, value) =>
  writeFile(
    folder + "/" + name + ".json",
    JSON.stringify(value, null, 2) + "\n",
  );
const session = await previewSession();
const speechOnly = process.argv.includes("--speech");
const uiOnly = p10 || process.argv.includes("--ui");
assert.ok(!(speechOnly && uiOnly), "Use no flag to run both");

async function testSpeech() {
  const report = {
    target: result.target,
    deployment: ready.id,
    model: "gemini-3.8-live",
    output: [],
    status: "RUNNING",
  };
  try {
    for (const [language, text] of [
      ["de", "Guten Morgen."],
      ["tr", "Günaydın."],
      ["de", "Tisch"],
      ["tr", "Merhaba"],
    ]) {
      const start = performance.now();
      const res = await hostedFetch(session, origin, "/api/translate/audio", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, language }),
      });
      if (!res.ok) {
        const error = await res.json().catch(() => null);
        throw Error(
          language +
            " received " +
            res.status +
            " " +
            (error?.code ?? "UNKNOWN"),
        );
      }
      assert.match(res.headers.get("content-type") ?? "", /^audio\/wav/);
      assert.match(res.headers.get("cache-control") ?? "", /no-store/);
      const bytes = Buffer.from(await res.arrayBuffer());
      assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
      assert.equal(bytes.toString("ascii", 8, 12), "WAVE");
      assert.equal(bytes.readUInt16LE(20), 1);
      assert.equal(bytes.readUInt16LE(22), 1);
      assert.equal(bytes.readUInt32LE(24), 24000);
      assert.equal(bytes.readUInt16LE(34), 16);
      assert.equal(bytes.readUInt32LE(40), bytes.length - 44);
      assert.ok(
        bytes.length > 10000 && bytes.subarray(44).some((value) => value),
      );
      report.output.push({
        language,
        sample: text,
        http: res.status,
        sample_rate_hz: 24000,
        size: bytes.length,
        duration_ms: Math.round((bytes.length - 44) / 48),
        request_ms: Math.round(performance.now() - start),
        sha256: createHash("sha256").update(bytes).digest("hex"),
      });
    }
    report.status = "PASS";
  } catch (error) {
    report.status = "FAIL";
    report.error = error.message;
    throw error;
  } finally {
    await save("preview-speech", report);
    console.log(JSON.stringify(report));
  }
}

function silentWav() {
  const size = 24000 * 2 * 12;
  const b = Buffer.alloc(44 + size);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + size, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(24000, 24);
  b.writeUInt32LE(48000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(size, 40);
  return b;
}

async function accessibility(page, selector) {
  let axe = new AxeBuilder({ page }).withTags([
    "wcag2a",
    "wcag2aa",
    "wcag21aa",
  ]);
  if (selector) axe = axe.include(selector);
  const { violations } = await axe.analyze();
  assert.deepEqual(
    violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
    [],
  );
}

async function testUi() {
  const browser = await chromium.launch({ args: ["--mute-audio"] });
  const viewports = [
    [320, 812, "dark"],
    [390, 844, "light"],
    [768, 1024, "dark"],
    [1024, 768, "light"],
    [1440, 960, "dark"],
    [1920, 1080, "light"],
  ];
  const mark = (page, title) =>
    page.getByRole("heading", { level: 1, name: title, exact: true });
  try {
    for (const [width, height, theme] of viewports) {
      result.last_view = { width, theme };
      const context = await browser.newContext({
        viewport: { width, height },
        reducedMotion: "reduce",
      });
      await context.addInitScript(
        (choice) => localStorage.setItem("theme", choice),
        theme,
      );
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      const browserErrors = [];
      page.on("pageerror", (error) => browserErrors.push(error.name));
      const go = async (path, locator) => {
        result.last_path = path;
        const next = await page.goto(origin + path, {
          waitUntil: "domcontentloaded",
          timeout: 30000,
        });
        assert.equal(next?.status(), 200, path);
        assert.equal(new URL(page.url()).pathname, path.split("?")[0], path);
        await expect(locator ?? page.locator("main h1")).toBeVisible();
        await expect(page.locator("html")).toHaveClass(
          new RegExp("\\b" + theme + "\\b"),
        );
        const geometry = await page.evaluate(() => {
          const main = document.querySelector("main.content");
          const lead = document.querySelector(".topbar-leading");
          const tools = document.querySelector(".topbar-tools");
          return {
            scroll: document.documentElement.scrollWidth,
            bad: [
              ...document.querySelectorAll(
                ".login-cover,.login-identity,.login-book-title,.login-panel,.dk-current,.dk-work-rail,.dk-chapter-index,main h1,.topbar > .row,.r19-reading-state .button,.r19-table",
              ),
            ].flatMap((e) => {
              const b = e.getBoundingClientRect();
              return b.left < -1 || b.right > innerWidth + 1
                ? [e.className || e.tagName]
                : [];
            }),
            left:
              main && lead
                ? Math.abs(
                    lead.getBoundingClientRect().left -
                      main.getBoundingClientRect().left -
                      parseFloat(getComputedStyle(main).paddingLeft),
                  )
                : 0,
            right:
              main && tools
                ? Math.abs(
                    tools.getBoundingClientRect().right -
                      main.getBoundingClientRect().right +
                      parseFloat(getComputedStyle(main).paddingRight),
                  )
                : 0,
          };
        });
        assert.ok(
          geometry.scroll <= width + 1,
          "Page overflow " + path + " " + width,
        );
        assert.deepEqual(geometry.bad, [], path + " " + width);
        assert.ok(
          geometry.left <= 2 && geometry.right <= 2,
          "Header alignment " +
            path +
            " " +
            width +
            " " +
            JSON.stringify(geometry),
        );
      };
      try {
        await go("/login", mark(page, "Giriş yap"));
        if (p10) {
          await expect(page.locator(".login-site-name")).toHaveText(
            "Deutscher Kater",
          );
          await expect(page.locator("main")).not.toContainText(
            /Wiederholung|Masterbook/i,
          );
        }
        await expect(
          page.getByRole("button", { name: "Giriş yap" }),
        ).toBeEnabled();
        await expect(page.locator("main")).not.toContainText(/Mert|Kardelen/i);
        if ([390, 1440].includes(width)) {
          await expect
            .poll(() =>
              page
                .locator(".login-cover .brand-logo:visible")
                .evaluate((el) => el.complete && el.naturalWidth > 0),
            )
            .toBe(true);
          await page.screenshot({
            path: folder + "/login-" + width + "-" + theme + ".png",
          });
          await accessibility(page);
        }
        await context.addCookies(
          session.cookies().map(({ name, value }) => ({
            name,
            value,
            url: origin + "/",
            httpOnly: true,
            sameSite: "Lax",
            secure: true,
          })),
        );
        await go("/", mark(page, p10 ? "Deutscher Kater" : "Genel bakış"));
        await expect(
          page.locator(
            p10 ? ".dk-current a.button" : ".study-continue a.button",
          ),
        ).toHaveCount(1);
        if (p10) {
          await expect(page.locator(".dk-chapter-index ol a")).toHaveCount(3);
          await expect(page.locator(".dk-work-rail ul a")).toHaveCount(3);
          await expect(page.locator(".dk-home-intro p")).toHaveText(
            "Türkçe açıklamalarla Almanca dersleri ve alıştırmalar.",
          );
        }
        await expect(
          page.locator(p10 ? ".dk-home" : ".study-overview"),
        ).not.toContainText(/Mert|Kardelen/i);
        await expect(
          page.getByRole("combobox", { name: "Görünüm teması" }),
        ).toBeVisible();
        if (width <= 760) {
          await page.getByRole("button", { name: "Menüyü aç" }).click();
          await expect(
            page
              .getByRole("dialog", { name: "Gezinme" })
              .getByRole("link", { name: "Ders", exact: true }),
          ).toBeVisible();
          await page.keyboard.press("Escape");
        } else {
          await expect(
            page
              .locator(".sidebar")
              .getByRole("link", { name: "Ders", exact: true }),
          ).toBeVisible();
        }
        if (width === 1440 || (p10 && width === 390)) {
          await page.screenshot({
            path: folder + "/overview-" + width + "-" + theme + ".png",
          });
          await accessibility(page);
        }
        await go("/progress", mark(page, "İlerleme"));
        const chapters = page.locator('main a[href^="/progress?chapter="]');
        await expect(chapters).toHaveCount(16);
        await expect(
          page.locator('main a[href^="/practice?goal="]'),
        ).toHaveCount(0);
        await go("/learn/R19-T-001");
        await expect(page.locator(".r19-listening")).toBeHidden();
        await expect(page.locator("main")).not.toContainText(
          "Dinlemek için metni seç",
        );
        const choiceGroup = page.getByRole("group", { name: "Konu bilgim" });
        await expect(choiceGroup.getByRole("button")).toHaveCount(3);
        const heights = await choiceGroup
          .getByRole("button")
          .evaluateAll((nodes) =>
            nodes.map((el) => Math.round(el.getBoundingClientRect().height)),
          );
        assert.ok(
          Math.min(...heights) >= 44 &&
            Math.max(...heights) - Math.min(...heights) <= 1,
          "Reading choices " + width,
        );
        if (width === 390)
          await page
            .locator(".r19-reading-state")
            .screenshot({ path: folder + "/lesson-status-390.png" });
        if (width === 320)
          await go("/learn/R19-T-032", page.locator(".r19-table").first());

        if ([390, 1440].includes(width)) {
          await go("/progress", mark(page, "İlerleme"));
          if (width === 1440)
            await page.screenshot({
              path: folder + "/progress-" + width + "-" + theme + ".png",
            });
          await chapters.first().click();
          await expect(page).toHaveURL(/\/progress\?chapter=/);
          const topic = page.locator(
            'main a[href="/progress?topic=R19-T-001"]',
          );
          await expect(topic).toBeVisible();
          await topic.click();
          await expect(page).toHaveURL(/\/progress\?topic=R19-T-001$/);
          await expect(
            page.getByText("Okuma durumu", { exact: true }),
          ).toBeVisible();
          await expect(
            page.getByText("Konu bilgim", { exact: true }),
          ).toBeVisible();
          await expect(
            page.getByRole("link", { name: "Dersi aç" }),
          ).toHaveAttribute("href", "/learn/R19-T-001");
          await page
            .locator('main a[href="/practice?goal=R19-O-001&topic=R19-T-001"]')
            .click();
          await expect(page.locator(".r19-activity").first()).toBeVisible();
          await go("/progress");
          await page
            .getByRole("searchbox", { name: "İlerlemede ara" })
            .fill("Dativ");
          await page.getByRole("button", { name: "Ara", exact: true }).click();
          await expect(
            page.getByRole("heading", { name: "Arama sonuçları" }),
          ).toBeVisible();
          await expect(
            page.locator('main a[href^="/progress?topic="]').first(),
          ).toBeVisible();
          await go("/practice", mark(page, "Alıştırmalar"));
          await expect(
            page.locator('main a[href^="/practice?chapter="]'),
          ).toHaveCount(16);
          await go("/today");
          await go("/errors");
          await go("/settings");
          await go("/curriculum", mark(page, "Ders"));
          await expect(
            page.locator('.r19-chapter a[href^="/learn/"]'),
          ).toHaveCount(183);

          await go("/tutor", mark(page, "Öğretmen"));
          const picker = page.getByRole("button", { name: /^Konu seç:/ });
          await picker.click();
          const dialog = page.getByRole("dialog", { name: "Konu seç" });
          const search = dialog.getByRole("combobox", { name: "Konu ara" });
          await expect(search).toBeFocused();
          await search.fill("Vorfeld");
          await expect(
            dialog.locator('[data-value="R19-T-001"]'),
          ).toBeVisible();
          if (width === 1440) {
            await accessibility(page, ".topic-picker-dialog");
            await page.screenshot({ path: folder + "/topic-search-1440.png" });
          }
          await search.fill("R19-T-001");
          await expect(dialog.getByRole("option")).toHaveCount(1);
          await search.press("Enter");
          await expect(dialog).toBeHidden();
          await expect(picker).toBeFocused();
          await expect(
            page.getByRole("link", { name: "Dersi aç" }),
          ).toHaveAttribute("href", "/learn/R19-T-001");

          const speech = [];
          await page.route("**/api/translate", (route) =>
            route.fulfill({ json: { translatedText: "Guten Morgen." } }),
          );
          await page.route("**/api/translate/audio", (route) => {
            speech.push(route.request().postDataJSON());
            return route.fulfill({
              contentType: "audio/wav",
              body: silentWav(),
            });
          });
          await page.getByRole("button", { name: "Çeviriyi aç" }).click();
          const translator = page.getByRole("dialog", { name: "Çeviri" });
          await expect(
            translator.getByRole("button", { name: "Kaynak metni dinle" }),
          ).toBeDisabled();
          await expect(
            translator.getByRole("button", { name: "Çeviriyi dinle" }),
          ).toBeDisabled();
          const source = translator.getByRole("textbox", {
            name: "Türkçe metin",
          });
          await source.fill("Günaydın.");
          await source.press("Enter");
          await expect(translator.locator(".translate-result")).toHaveText(
            "Guten Morgen.",
          );
          assert.equal(speech.length, 0, "No autoplay");
          await translator
            .getByRole("button", { name: "Kaynak metni dinle" })
            .click();
          await expect
            .poll(() => translator.locator("audio").evaluate((el) => el.paused))
            .toBe(false);
          await translator
            .getByRole("button", { name: "Kaynak sesini durdur" })
            .click();
          await expect
            .poll(() => translator.locator("audio").evaluate((el) => el.paused))
            .toBe(true);
          await translator
            .getByRole("button", { name: "Kaynak metni dinle" })
            .click();
          await expect
            .poll(() => translator.locator("audio").evaluate((el) => el.paused))
            .toBe(false);
          assert.equal(
            speech.length,
            1,
            "Replay reuses the clip in this dialog",
          );
          await translator
            .getByRole("button", { name: "Çeviriyi dinle" })
            .click();
          await expect
            .poll(() => translator.locator("audio").evaluate((el) => el.paused))
            .toBe(false);
          assert.deepEqual(speech, [
            { text: "Günaydın.", language: "tr" },
            { text: "Guten Morgen.", language: "de" },
          ]);
          await source.fill("Merhaba.");
          await expect
            .poll(() => translator.locator("audio").evaluate((el) => el.paused))
            .toBe(true);
          assert.equal(speech.length, 2, "Editing does not start sound");
          if (width === 390) {
            await expect(translator.locator(".translate-result")).toHaveText(
              "Guten Morgen.",
            );
            await accessibility(page, ".translate-popover");
            await page.screenshot({ path: folder + "/translate-390.png" });
          }
          await translator
            .getByRole("button", { name: "Dilleri değiştir" })
            .click();
          await expect(
            translator.getByRole("textbox", { name: "Almanca metin" }),
          ).toBeVisible();
          if (width === 1440 && !p10) {
            await page.unroute("**/api/translate/audio");
            await translator
              .getByRole("textbox", { name: "Almanca metin" })
              .fill("Guten Morgen.");
            const response = page.waitForResponse(
              (res) => new URL(res.url()).pathname === "/api/translate/audio",
              { timeout: 30000 },
            );
            await translator
              .getByRole("button", { name: "Kaynak metni dinle" })
              .click();
            assert.equal((await response).status(), 200);
            await expect
              .poll(
                () => translator.locator("audio").evaluate((el) => el.paused),
                { timeout: 10000 },
              )
              .toBe(false);
          }
          await page.keyboard.press("Escape");
          await expect(translator).toBeHidden();
        }
        assert.deepEqual(browserErrors, []);
        result.widths.push({ width, height, theme, status: "PASS" });
      } catch (error) {
        result.observed_path =
          new URL(page.url()).pathname + new URL(page.url()).search;
        result.observed_heading = await page
          .locator("main h1")
          .first()
          .textContent({ timeout: 1000 })
          .catch(() => null);
        result.browser_errors = browserErrors;
        throw error;
      } finally {
        await context.close();
      }
    }
    delete result.last_path;
    delete result.last_view;
    result.status = "PASS";
    result.audio_ui = p10
      ? "Existing pronunciation controls: silent fixture for both languages, replay and stop; provider unchanged"
      : "Muted playback of a genuine Gemini WAV plus synthetic dual-language, replay, stop and edit checks";
    result.accessibility = "Automated Axe WCAG A/AA sample";
    result.browser = browser.version();
  } catch (error) {
    result.status = "FAIL";
    result.error = error.message;
    throw error;
  } finally {
    await browser.close();
    await save("preview-browser", result);
    console.log(JSON.stringify(result));
  }
}

try {
  if (speechOnly) await testSpeech();
  else if (uiOnly) await testUi();
  else {
    const results = await Promise.allSettled([testSpeech(), testUi()]);
    for (const attempt of results)
      if (attempt.status === "rejected") throw attempt.reason;
  }
} finally {
  await session.signOut();
}
