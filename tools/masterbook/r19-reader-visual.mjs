import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tsImport } from "tsx/esm/api";
import { loadR19Package } from "./r19-db-rows.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const output = join(root, "artifacts/r19/P4");
await mkdir(output, { recursive: true });
const bundle = await loadR19Package(root);
const imported = await tsImport(
  "../../components/r19-reader.tsx",
  import.meta.url,
);
const R19Reader = imported.R19Reader ?? imported.default?.R19Reader;
assert.equal(typeof R19Reader, "function");
const catalog = {
  edition_id: bundle.release.edition_id,
  chapters: [],
  topics: bundle.contract.topics.map((t) => ({
    anchor: t.anchor,
    code: t.code,
  })),
};
const body = bundle.corpus.topics
  .map((source, index) => {
    const definition = bundle.contract.topics[index];
    const topic = {
      ...source,
      edition_id: bundle.release.edition_id,
      title: definition.title,
      diagrams: bundle.corpus.diagrams.filter((d) => d.topic_id === source.id),
    };
    const content = renderToStaticMarkup(
      createElement(R19Reader, { topic, catalog }),
    );
    return `<section class="r19-lesson" data-reader-topic="${source.id}"><header class="page-heading"><h1>${definition.title}</h1></header>${content}</section>`;
  })
  .join("");
const css = (await readFile(join(root, "app/globals.css"), "utf8")).replace(
  /^@import[^;]+;/m,
  "",
);
const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>R19 reader verification</title><style>${css}</style></head><body><main class="content">${body}</main></body></html>`;
const report = {
  scope:
    "Standalone rendering of the actual R19 reader and stylesheet; not Auth, deployed UI, hydration or live TTS proof",
  browser: null,
  source_lock: bundle.release.source_lock,
  checks: [],
  status: "RUNNING",
};
let browser;
try {
  browser = await chromium.launch({ headless: true });
  report.browser = browser.version();
  for (const width of [1440, 375])
    for (const theme of ["light", "dark"]) {
      const page = await browser.newPage({
        viewport: { width, height: 1000 },
        deviceScaleFactor: 1,
      });
      try {
        await page.setContent(html, { waitUntil: "domcontentloaded" });
        await page.evaluate((value) => {
          document.documentElement.className = value;
        }, theme);
        await page.locator(".r19-table").first().focus();
        assert(
          await page
            .locator(".r19-table")
            .first()
            .evaluate((el) => document.activeElement === el),
        );
        const findings = await page.evaluate(() => {
          const all = [...document.querySelectorAll("[id]")];
          const ids = new Set();
          const duplicates = [];
          for (const el of all) {
            if (ids.has(el.id)) duplicates.push(el.id);
            ids.add(el.id);
          }
          const overflow = [
            ...document.querySelectorAll(".r19-node,.r19-diagram"),
          ]
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return (
                r.left < -0.5 ||
                r.right > innerWidth + 0.5 ||
                el.scrollWidth > el.clientWidth + 1
              );
            })
            .map((el) => el.id);
          const tables = [...document.querySelectorAll(".r19-table")];
          const scrollable = tables.filter(
            (el) => el.scrollWidth > el.clientWidth + 1,
          );
          const blocked = [];
          for (const el of scrollable) {
            el.scrollLeft = el.scrollWidth;
            if (el.scrollLeft < 1) blocked.push(el.closest("[id]")?.id);
            el.scrollLeft = 0;
          }
          return {
            topics: document.querySelectorAll("article.r19-book").length,
            nodes: document.querySelectorAll(".r19-node").length,
            tables: tables.length,
            cells: document.querySelectorAll(".r19-table th,.r19-table td")
              .length,
            diagrams: document.querySelectorAll(".r19-diagram").length,
            duplicates,
            overflow,
            scrollable_tables: scrollable.length,
            blocked_scroll: blocked,
            header_scope_errors: document.querySelectorAll(
              '.r19-table th:not([scope="col"])',
            ).length,
          };
        });
        assert.equal(findings.topics, 183);
        assert.equal(findings.nodes, 2337);
        assert.equal(findings.tables, 58);
        assert.equal(findings.cells, 1372);
        assert.equal(findings.diagrams, 6);
        assert.deepEqual(findings.duplicates, []);
        assert.deepEqual(findings.overflow, []);
        assert.deepEqual(findings.blocked_scroll, []);
        assert.equal(findings.header_scope_errors, 0);
        await page.evaluate(() => scrollTo(0, 0));
        await page.screenshot({
          path: join(output, `reader_${theme}_${width}.png`),
        });
        await page
          .locator(".r19-diagram")
          .first()
          .screenshot({ path: join(output, `diagram_${theme}_${width}.png`) });
        await page
          .locator(".r19-table")
          .first()
          .screenshot({ path: join(output, `table_${theme}_${width}.png`) });
        report.checks.push({ width, theme, ...findings, status: "PASS" });
      } finally {
        await page.close();
      }
    }
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = error.message;
  process.exitCode = 1;
} finally {
  await browser?.close();
  await writeFile(
    join(output, "reader_visual_report.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
}
console.log(JSON.stringify(report, null, 2));
