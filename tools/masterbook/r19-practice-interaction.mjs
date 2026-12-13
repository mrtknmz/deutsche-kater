import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { build } from "esbuild";
const output = "artifacts/r19/P5";
await mkdir(output, { recursive: true });
const practice = {
  edition_id: "45c52e21-1a5e-5055-b1e5-2d3035261c68",
  objective: { code: "R19-O-001" },
  exercises: [
    {
      code: "R19-TEST-CLOSED",
      content_sha256: "a".repeat(64),
      kind: "closed",
      prompt_markdown:
        "Zaman öbeği başta olduğunda ana cümlede çekimli fiil ikinci ögede yer alır. Hangi cümlede bu sıra korunuyor?",
      instructions_tr: null,
      options: [
        { option_order: 1, option_text: "Heute lerne ich Deutsch." },
        { option_order: 2, option_text: "Heute ich lerne Deutsch." },
      ],
    },
    {
      code: "R19-TEST-OPEN",
      content_sha256: "b".repeat(64),
      kind: "open_feedback",
      prompt_markdown:
        "Bugün yaptığın bir şeyi zaman öbeğini başa alarak Almanca anlatabilirsin.",
      instructions_tr: null,
      options: [],
    },
  ],
};
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {R19PracticeActivities} from './components/r19-practice.tsx';const root=createRoot(document.getElementById('root'));root.render(React.createElement(R19PracticeActivities,{practice:window.__practice}));`,
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
const css = (await readFile("app/globals.css", "utf8")).replace(
  /^@import[^;]+;/m,
  "",
);
const report = {
  status: "RUNNING",
  scope:
    "Actual practice client with synthetic key/feedback HTTP fixtures; no published question bank, Next/Auth/live DB/provider or deployment proof",
  checks: [],
};
let browser;
try {
  browser = await chromium.launch({ headless: true });
  for (const width of [1440, 375])
    for (const theme of ["light", "dark"]) {
      const page = await browser.newPage({ viewport: { width, height: 1100 } }),
        errors = [],
        closedCalls = [],
        openCalls = [];
      let stale = false;
      page.on("pageerror", (error) => errors.push(error.message));
      await page.route("https://r19-practice.test/**", async (route) => {
        const url = route.request().url();
        if (url.includes("/api/r19/practice/")) {
          const body = route.request().postDataJSON(),
            closed = url.endsWith("/closed");
          const calls = closed ? closedCalls : openCalls;
          calls.push(body);
          if (stale && !closed)
            return route.fulfill({
              status: 409,
              contentType: "application/json",
              body: JSON.stringify({
                code: "MATERIAL_CHANGED",
                error: "Alıştırma güncellendi.",
              }),
            });
          if (closed && calls.length === 1)
            return route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ error: "Yanıt şu anda kaydedilemiyor." }),
            });
          const feedback = {
            summaryTr:
              "Özne ikinci konumdaki çekimli fiilden sonra gelir. Heute lerne ich Deutsch cümlesinde bu sıra korunur.",
            strengthsTr: [],
            suggestionsTr: [
              "Başka bir günle de benzer bir cümle kurabilirsin.",
            ],
            correctedText: "Heute lerne ich Deutsch.",
            errors: [
              {
                typeCode: "VERB_POSITION",
                excerpt: "Heute ich lerne",
                correctedForm: "Heute lerne ich",
                explanationTr:
                  "Zaman öbeği ilk ögedir; çekimli fiil onu izler.",
                severity: 2,
              },
            ],
            retryRequired: true,
          };
          const result = closed
            ? {
                saved: true,
                attemptId: 1,
                isCorrect: true,
                explanationTr: "Heute ilk ögedir; lerne ikinci konumdadır.",
                countsTowardPractice: true,
              }
            : calls.length === 1
              ? {
                  saved: true,
                  attemptId: 7,
                  pending: true,
                  feedback: null,
                  message: "Yanıtın kaydedildi; yorum şu anda hazırlanamadı.",
                }
              : { saved: true, attemptId: 7, pending: false, feedback };
          return route.fulfill({
            status: !closed && calls.length === 1 ? 202 : 200,
            contentType: "application/json",
            body: JSON.stringify(result),
          });
        }
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html lang="tr" class="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><main class="content"><h1>Biraz uygulayalım.</h1><div id="root"></div></main></body></html>`,
        });
      });
      await page.goto("https://r19-practice.test/practice");
      await page.evaluate((value) => {
        window.__practice = value;
      }, practice);
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const activities = page.locator(".r19-activity"),
        closed = activities.nth(0),
        open = activities.nth(1);
      await expect(activities).toHaveCount(2);
      assert.equal(closedCalls.length + openCalls.length, 0);
      await closed
        .getByRole("radio", { name: "Heute lerne ich Deutsch." })
        .check();
      await closed
        .getByRole("button", { name: "Yanıtımı değerlendir" })
        .click();
      await expect(closed.getByRole("alert")).toContainText("kaydedilemiyor");
      await closed
        .getByRole("button", { name: "Yanıtımı değerlendir" })
        .click();
      await expect(closed.getByRole("status")).toContainText("Doğru");
      assert.deepEqual(
        closedCalls[1],
        closedCalls[0],
        "network retry preserves request identity, choice, confidence and time",
      );
      const input = open.getByRole("textbox", { name: "Yanıtın", exact: true });
      await input.fill("Heute ich lerne Deutsch.");
      await open.getByRole("button", { name: "Yanıtımı değerlendir" }).click();
      await expect(open.getByRole("status")).toContainText(
        "Yanıtın kaydedildi",
      );
      await expect(input).toHaveValue("Heute ich lerne Deutsch.");
      await open
        .getByRole("button", { name: "Yorumu yeniden kontrol et" })
        .click();
      await expect(open.getByRole("status")).toContainText(
        "Özne ikinci konumdaki",
      );
      assert.deepEqual(
        openCalls[1],
        openCalls[0],
        "pending feedback retries the saved attempt",
      );
      assert.equal(openCalls[0].retryOf, null);
      assert.equal(closedCalls[0].editionId, practice.edition_id);
      const geometry = await page.evaluate(() => ({
        width: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
      }));
      assert.ok(geometry.scroll <= geometry.width + 1);
      await page.screenshot({
        path: `${output}/practice_${theme}_${width}.png`,
        fullPage: true,
      });
      await input.fill("Morgen lerne ich Deutsch.");
      stale = true;
      await open.getByRole("button", { name: "Yanıtımı değerlendir" }).click();
      await expect(open.getByRole("alert")).toContainText(
        "Alıştırma güncellendi",
      );
      await expect(input).toBeDisabled();
      assert.notEqual(openCalls[2].requestId, openCalls[0].requestId);
      assert.equal(openCalls[2].retryOf, 7);
      await expect(
        open.getByRole("link", { name: "Alıştırmayı yenile" }),
      ).toHaveAttribute("href", "/practice?goal=R19-O-001");
      assert.deepEqual(errors, []);
      report.checks.push({
        width,
        theme,
        status: "PASS",
        noAutomaticSubmission: true,
        stableClosedRetry: true,
        pendingOpenSaved: true,
        stableOpenRetry: true,
        ownRetryParent: true,
        staleGuard: true,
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
    `${output}/practice_interaction_report.json`,
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
}
