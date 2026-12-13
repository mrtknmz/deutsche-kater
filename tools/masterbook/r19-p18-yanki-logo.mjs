import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
const baseline = process.argv.includes("--baseline");
const dir = "artifacts/r19/P18/";
const read = async (name) =>
  JSON.parse(await readFile(dir + name + ".json", "utf8"));
const expected = baseline ? null : await read("yanki-logo-before");
const inspect = baseline ? null : await read("final_production_inspect");
if (inspect) {
  assert.equal(inspect.readyState, "READY");
  assert.equal(inspect.target, "production");
  assert.match(
    inspect.url,
    /^deutscher-kater-[a-z0-9-]+-mert-ks-projects\.vercel\.app$/u,
  );
}
const origin = inspect
  ? "https://" + inspect.url
  : "https://deutscher-kater.vercel.app";
const image = await fetch(origin + "/login-yanki.svg", {
  redirect: "error",
  signal: AbortSignal.timeout(15000),
});
assert.equal(image.status, 200);
const artSha256 = createHash("sha256")
  .update(Buffer.from(await image.arrayBuffer()))
  .digest("hex");
if (expected) assert.equal(artSha256, expected.artSha256);
const browser = await chromium.launch({
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const observations = [];
try {
  for (const theme of ["dark", "light"]) {
    const context = await browser.newContext({
      colorScheme: theme,
      reducedMotion: "reduce",
    });
    await context.addInitScript(
      (theme) => localStorage.setItem("theme", theme),
      theme,
    );
    const page = await context.newPage();
    for (const [width, height] of [
      [1440, 900],
      [1280, 850],
      [768, 850],
      [390, 780],
      [320, 568],
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto(origin + "/login");
      await expect(
        page.getByRole("button", { name: "Giriş", exact: true }),
      ).toBeEnabled();
      const image = page.getByRole("img", {
        name: "Deutscher Kater",
        exact: true,
      });
      await expect(image).toBeVisible();
      await image.evaluate((img) => img.decode());
      const box = await image.evaluate((logo) => {
        const bounds = (node) => {
          const b = node.getBoundingClientRect();
          return [b.left, b.top, b.width, b.height];
        };
        const form = document.querySelector("main form");
        const art = document.querySelector("main > div[aria-hidden=true]");
        const a = logo.getBoundingClientRect(),
          b = form.getBoundingClientRect();
        return {
          logo: bounds(logo),
          form: bounds(form),
          art: bounds(art),
          fields: [...form.querySelectorAll("input,button")].map(bounds),
          axis: (a.left + a.width / 2 - b.left) / b.width,
          clear:
            a.bottom < b.top &&
            a.top > 0 &&
            a.left >= b.left &&
            a.right <= b.right,
          scroll: document.documentElement.scrollWidth,
          dark: document.documentElement.classList.contains("dark"),
        };
      });
      assert.equal(box.scroll, width);
      assert.equal(box.dark, theme === "dark");
      assert.ok(box.clear);
      if (expected) {
        const old = expected.observations.find(
          (o) => o.width === width && o.theme === theme,
        );
        assert.ok(old);
        assert.ok(Math.abs(box.logo[2] / old.logo[2] - 1.2) < 0.002);
        assert.ok(Math.abs(box.axis - 0.381966) < 0.002);
        for (const group of ["form", "art", "fields"])
          for (const [index, value] of box[group].flat().entries())
            assert.ok(
              Math.abs(value - old[group].flat()[index]) < 0.6,
              "Only the logo may move",
            );
        assert.ok(
          Math.abs(box.logo[1] + box.logo[3] - old.logo[1] - old.logo[3]) < 0.6,
        );
        if ([1440, 390].includes(width))
          await page.screenshot({
            path: dir + "yanki-logo-" + theme + "-" + width + ".png",
          });
      }
      observations.push({ width, height, theme, ...box });
    }
    await context.close();
  }
  const proof = {
    status: "PASS",
    deployment: inspect?.id ?? "p17-live",
    artSha256,
    observations,
    ...(baseline
      ? {}
      : { logoScale: 1.2, formAxis: 0.381966, fieldsUnmoved: true }),
  };
  await writeFile(
    dir + (baseline ? "yanki-logo-before.json" : "yanki-logo-acceptance.json"),
    JSON.stringify(proof, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      status: proof.status,
      deployment: proof.deployment,
      viewports: observations.length,
      fieldsUnmoved: proof.fieldsUnmoved,
    }),
  );
} finally {
  await browser.close();
}
