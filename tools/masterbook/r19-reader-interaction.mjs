import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { chromium, expect } from "@playwright/test";
import { build } from "esbuild";
import { tsImport } from "tsx/esm/api";
import { loadR19Package } from "./r19-db-rows.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const output = join(
  root,
  process.argv.includes("--p9") ? "artifacts/r19/P9" : "artifacts/r19/P4",
);
await mkdir(output, { recursive: true });
const bundle = await loadR19Package(root);
const original = bundle.corpus.topics[0];
const imported = await tsImport(
  "../../components/r19-reader.tsx",
  import.meta.url,
);
const Reader = imported.R19Reader ?? imported.default?.R19Reader;
const catalog = {
  edition_id: bundle.release.edition_id,
  chapters: [],
  topics: bundle.contract.topics.map((t) => ({
    anchor: t.anchor,
    code: t.code,
  })),
};
const bookHTML = renderToStaticMarkup(
  createElement(Reader, {
    topic: {
      ...original,
      diagrams: bundle.corpus.diagrams.filter(
        (d) => d.topic_id === original.id,
      ),
    },
    catalog,
  }),
);
const fixture = {
  editionId: bundle.release.edition_id,
  topic: { code: "R19-T-001", read_at: null, self_assessment: null },
  bookHTML,
};
const compiled = await build({
  stdin: {
    resolveDir: root,
    contents: `import React from 'react';import {createRoot} from 'react-dom/client';
import {R19StudyTools} from './components/r19-study-tools.tsx';
const data=window.__fixture;const root=createRoot(document.getElementById('root'));
root.render(React.createElement(R19StudyTools,{editionId:data.editionId,topic:data.topic},React.createElement('div',{dangerouslySetInnerHTML:{__html:data.bookHTML}})));
window.__unmountFixture=()=>root.unmount();`,
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
const js = compiled.outputFiles[0].text;
const css = (await readFile(join(root, "app/globals.css"), "utf8")).replace(
  /^@import[^;]+;/m,
  "",
);
const html = `<!doctype html><html lang="tr" class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><main class="content"><div id="root">${bookHTML}</div></main></body></html>`;
const wav = Buffer.alloc(44 + 8000 * 2 * 8);
wav.write("RIFF");
wav.writeUInt32LE(wav.length - 8, 4);
wav.write("WAVEfmt ", 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(8000, 24);
wav.writeUInt32LE(16000, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write("data", 36);
wav.writeUInt32LE(wav.length - 44, 40);
const report = {
  scope:
    "Actual client reading/audio controls with synthetic intercepted HTTP and silent audio; not Next Auth, live DB/provider or deployment proof",
  status: "RUNNING",
  checks: [],
};
let browser;
try {
  browser = await chromium.launch({ headless: true });
  report.browser = browser.version();
  for (const width of [1440, 375]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const calls = [];
    let stale = false;
    let releaseSecondAudio;
    const secondAudio = new Promise((resolve) => {
      releaseSecondAudio = resolve;
    });
    try {
      await page.route("https://r19.test/**", async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (path === "/lesson")
          return route.fulfill({ contentType: "text/html", body: html });
        if (path.startsWith("/audio/"))
          return route.fulfill({ contentType: "audio/wav", body: wav });
        const body = request.postDataJSON();
        calls.push({ path, body });
        if (path === "/api/r19/reading") {
          if (stale && body.event === "read")
            return route.fulfill({
              status: 409,
              json: {
                error: "Ders içeriği güncellendi. Sayfayı yenileyebilirsin.",
                code: "MATERIAL_CHANGED",
              },
            });
          return route.fulfill({
            json: {
              topic_code: body.topicCode,
              read_at: body.event === "read" ? new Date().toISOString() : null,
              self_assessment: body.selfAssessment ?? null,
            },
          });
        }
        if (path === "/api/r19/audio") {
          if (body.locale === "tr-TR") await secondAudio;
          return route.fulfill({
            json: { audioUrl: `https://r19.test/audio/${body.locale}.wav` },
          });
        }
        throw Error("Unexpected test request: " + path);
      });
      await page.goto("https://r19.test/lesson", { waitUntil: "networkidle" });
      assert.equal(
        calls.length,
        0,
        "Server-only/prefetched markup must not record reading",
      );
      await page.evaluate((data) => {
        window.__fixture = data;
      }, fixture);
      await page.addScriptTag({ content: js });
      await expect
        .poll(() => calls.filter((c) => c.body.event === "opened").length)
        .toBe(1);
      await expect(page.locator(".r19-listening")).toBeHidden();
      const snapshot = await page.locator("body").ariaSnapshot();
      assert(snapshot.includes("Okundu olarak işaretle"));
      await page
        .getByRole("button", { name: "Okundu olarak işaretle", exact: true })
        .click();
      await expect(page.locator(".r19-read-complete")).toHaveText("Okundu");
      await page
        .getByRole("button", { name: "Kullanabiliyorum", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: "Kullanabiliyorum", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      assert.equal(calls.filter((c) => c.body.event === "read").length, 1);
      assert(
        calls.some(
          (c) =>
            c.body.event === "self_assessed" &&
            c.body.selfAssessment === "comfortable",
        ),
      );
      assert(
        calls.every(
          (c) =>
            !("userId" in c.body) &&
            !("score" in c.body) &&
            !("mastery" in c.body),
        ),
      );
      assert.equal(
        calls.filter((c) => c.path === "/api/r19/audio").length,
        0,
        "Audio must wait for an explicit click",
      );
      await page.locator("audio").evaluate((el) => {
        window.__readerAudio = el;
      });
      const sentence = page
        .locator(".r19-node strong")
        .filter({ hasText: "Heute beginnt der Kurs um neun." })
        .first();
      assert(await sentence.isVisible());
      await sentence.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      });
      await page
        .getByRole("button", { name: "Almanca dinle", exact: true })
        .click();
      await expect
        .poll(() => calls.filter((c) => c.path === "/api/r19/audio").length)
        .toBe(1);
      await expect
        .poll(() => page.locator("audio").evaluate((el) => !el.paused))
        .toBe(true);
      await page
        .getByRole("button", { name: "Türkçe dinle", exact: true })
        .click();
      try {
        await expect
          .poll(() => calls.filter((c) => c.path === "/api/r19/audio").length)
          .toBe(2);
        await expect
          .poll(() =>
            page
              .locator("audio")
              .evaluate((el) => el.paused && el.getAttribute("src") === null),
          )
          .toBe(true);
      } finally {
        releaseSecondAudio();
      }
      await expect
        .poll(() => page.locator("audio").evaluate((el) => !el.paused))
        .toBe(true);
      const sourceCalls = calls.filter((c) => c.path === "/api/r19/audio");
      assert.deepEqual(
        sourceCalls.map((c) => c.body.locale),
        ["de-DE", "tr-TR"],
      );
      assert(
        sourceCalls.every(
          (c) =>
            c.body.editionId === fixture.editionId &&
            c.body.sourceId.startsWith("r19-t001-n") &&
            c.body.text === "Heute beginnt der Kurs um neun.",
        ),
      );
      const font = await page
        .locator(".r19-node p")
        .first()
        .evaluate((el) => {
          const s = getComputedStyle(el);
          return {
            font_weight: s.fontWeight,
            font_size: s.fontSize,
            font_family: s.fontFamily,
          };
        });
      await page.screenshot({
        path: join(output, `interaction_dark_${width}.png`),
      });
      await page.evaluate(() => window.__unmountFixture());
      await expect
        .poll(() => page.evaluate(() => window.__readerAudio.paused))
        .toBe(true);
      stale = true;
      await page.evaluate((data) => {
        window.__fixture = data;
      }, fixture);
      await page.addScriptTag({ content: js });
      await page
        .getByRole("button", { name: "Okundu olarak işaretle", exact: true })
        .click();
      await expect(page.getByRole("alert")).toContainText(
        "Sayfayı yenileyebilirsin",
      );
      await expect(
        page.getByRole("button", {
          name: "Okundu olarak işaretle",
          exact: true,
        }),
      ).toBeEnabled();
      await page.evaluate(() => window.__unmountFixture());
      report.checks.push({
        width,
        status: "PASS",
        font,
        no_prefetch_read: true,
        reading_separate: true,
        self_report_separate: true,
        audio_source_bound: true,
        no_autoplay: true,
        previous_audio_cancelled: true,
        unmount_paused: true,
        stale_read_not_marked: true,
      });
    } finally {
      await page.close();
    }
  }
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = error.message;
  report.failure = error.stack
    ?.split("\n")
    .find((line) => line.includes("r19-reader-interaction.mjs:"))
    ?.trim();
  process.exitCode = 1;
} finally {
  await browser?.close();
  await writeFile(
    join(output, "reader_interaction_report.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
}
console.log(JSON.stringify(report, null, 2));
