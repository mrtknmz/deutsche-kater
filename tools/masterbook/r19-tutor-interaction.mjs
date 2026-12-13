import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { build } from "esbuild";
import { loadR19Package } from "./r19-db-rows.mjs";

const root = process.cwd();
const output =
  root +
  (process.argv.includes("--p9") ? "/artifacts/r19/P9" : "/artifacts/r19/P5");
await mkdir(output, { recursive: true });
const data = await loadR19Package(root);
const catalog = {
  edition_id: data.release.edition_id,
  chapters: data.corpus.chapters,
  topics: data.corpus.topics.map((topic) => ({
    ...topic,
    nodes: undefined,
    body_markdown: undefined,
    read_at: null,
    self_assessment: null,
    objectives: [],
  })),
};
const compiled = await build({
  stdin: {
    resolveDir: root,
    contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {Tutor} from './components/tutor.tsx';
const root=createRoot(document.getElementById('root'));root.render(React.createElement(Tutor,{catalog:window.__catalog,initialMessages:[],initialTopic:'R19-T-001'}));window.__unmount=()=>root.unmount();`,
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
const css = (await readFile("app/globals.css", "utf8")).replace(
  /^@import[^;]+;/m,
  "",
);
const report = {
  status: "RUNNING",
  scope:
    "Actual Tutor client component with synthetic NDJSON HTTP; not full Next/Auth/live DB/provider or deployment proof",
  checks: [],
};
const threadId = "22222222-2222-4222-8222-222222222222";
let browser;
try {
  browser = await chromium.launch({ headless: true });
  for (const width of [1440, 375])
    for (const theme of ["light", "dark"]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = [];
      const calls = [];
      let stale = false;
      page.on("pageerror", (error) => errors.push(error.message));
      await page.route("https://r19-tutor.test/**", async (route) => {
        if (route.request().url().endsWith("/api/tutor")) {
          const input = route.request().postDataJSON();
          calls.push(input);
          if (stale)
            return route.fulfill({
              status: 409,
              contentType: "application/json",
              body: JSON.stringify({
                code: "MATERIAL_CHANGED",
                error: "Ders içeriği güncellendi.",
              }),
            });
          const events =
            calls.length === 1
              ? [
                  { type: "thread", threadId },
                  {
                    type: "error",
                    error: "Yanıt tamamlanamadı. Yeniden gönderebilirsin.",
                  },
                ]
              : [
                  { type: "thread", threadId },
                  {
                    type: "sources",
                    sources: [
                      {
                        title: catalog.topics[0].title,
                        href: "/learn/R19-T-001#r19-t001-n001",
                      },
                    ],
                  },
                  {
                    type: "text",
                    text: "Çekimli fiil ana cümlede ikinci konumdadır. **Heute lerne ich Deutsch.**",
                  },
                  { type: "done" },
                ];
          // The last event intentionally has no newline.
          return route.fulfill({
            status: 200,
            contentType: "application/x-ndjson",
            body: events.map((e) => JSON.stringify(e)).join("\n"),
          });
        }
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html lang="tr" class="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body><main class="content"><h1>Birlikte çalışalım.</h1><div id="root"></div></main></body></html>`,
        });
      });
      await page.goto("https://r19-tutor.test/tutor");
      await page.evaluate((value) => {
        window.__catalog = value;
      }, catalog);
      await page.addScriptTag({ content: js });
      const picker = page.getByRole("button", { name: /^Konu seç:/ });
      await expect(picker).toContainText(catalog.topics[0].title);
      await picker.click();
      const topicSearch = page.getByRole("combobox", { name: "Konu ara" });
      await expect(topicSearch).toBeFocused();
      await expect(page.getByRole("option")).toHaveCount(184);
      await expect(page.locator("[cmdk-group]")).toHaveCount(16);
      await page.keyboard.press("Escape");
      await expect(picker).toBeFocused();
      assert.equal(calls.length, 0, "no automatic model request");
      const input = page.getByRole("textbox", {
        name: "Soru",
      });
      await input.fill("Fiil neden ikinci sırada?");
      await input.press("Shift+Enter");
      assert.equal(calls.length, 0, "Shift+Enter does not submit");
      await input.press("Enter");
      await expect(page.getByRole("alert")).toContainText(
        "Yanıt tamamlanamadı",
      );
      await expect(page.locator(".message")).toHaveCount(2);
      const firstRequest = calls[0];
      assert.equal(firstRequest.editionId, catalog.edition_id);
      assert.equal(firstRequest.topicCode, "R19-T-001");
      await page.getByRole("button", { name: "Gönder" }).click();
      await expect(page.locator(".message.assistant")).toContainText(
        "Çekimli fiil",
      );
      await expect(page.locator(".message")).toHaveCount(2);
      await expect(input).toHaveValue("");
      assert.equal(
        calls[1].requestId,
        firstRequest.requestId,
        "retry keeps request identity",
      );
      assert.equal(
        calls[1].threadId,
        threadId,
        "retry continues the captured thread",
      );
      await expect(
        page
          .getByRole("navigation", {
            name: "İlgili dersler",
          })
          .getByRole("link"),
      ).toHaveAttribute("href", "/learn/R19-T-001#r19-t001-n001");
      const geometry = await page.evaluate(() => ({
        width: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
        overflow: [
          ...document.querySelectorAll(".message,select,textarea,button"),
        ]
          .filter((el) => el.getBoundingClientRect().right > innerWidth + 1)
          .map((el) => el.tagName),
      }));
      assert.ok(geometry.scroll <= geometry.width + 1, "no page overflow");
      assert.deepEqual(geometry.overflow, []);
      await page.screenshot({
        path: `${output}/tutor_${theme}_${width}.png`,
        fullPage: true,
      });
      await page.getByRole("button", { name: "Yeni konuşma" }).click();
      await expect(page.locator(".message")).toHaveCount(0);
      await picker.click();
      await topicSearch.fill("R19-T-002");
      await expect(page.getByRole("option")).toHaveCount(1);
      await topicSearch.press("Enter");
      await expect(picker).toContainText(catalog.topics[1].title);
      await input.fill("Dativ nasıl kullanılır?");
      stale = true;
      await page.getByRole("button", { name: "Gönder" }).click();
      await expect(page.getByRole("alert")).toContainText(
        "Ders içeriği güncellendi.",
      );
      await expect(input).toBeDisabled();
      await expect(
        page.getByRole("link", { name: "Sayfayı yenile" }),
      ).toHaveAttribute("href", "/tutor");
      assert.notEqual(calls[2].requestId, firstRequest.requestId);
      assert.equal(
        calls[2].threadId,
        undefined,
        "new conversation starts independently",
      );
      assert.equal(calls[2].topicCode, "R19-T-002");
      await page.evaluate(() => window.__unmount());
      assert.deepEqual(errors, []);
      report.checks.push({
        width,
        theme,
        status: "PASS",
        topics: 183,
        noAutomaticRequest: true,
        retryIdempotent: true,
        noDuplicateTurn: true,
        citations: true,
        staleEditionGuard: true,
        keyboard: true,
        pageOverflow: false,
      });
      await page.close();
    }
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = error.message;
  throw error;
} finally {
  await browser?.close();
  await writeFile(
    `${output}/tutor_interaction_report.json`,
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
}
