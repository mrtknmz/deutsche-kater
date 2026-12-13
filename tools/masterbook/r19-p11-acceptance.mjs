import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { chromium, expect as assertions } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { hostedFetch, previewSession } from "./r19-hosted-session.mjs";
import { buildNarration, narrationRecipe } from "../../lib/r19/narration.ts";
import { LESSON_NARRATION_CACHE } from "../../lib/ai/lesson-narration-voice.ts";

const p12 = process.argv.includes("--p12");
const warmup = p12 && process.argv.includes("--audio-warmup");
const dir = "artifacts/r19/" + (p12 ? "P12" : "P11");
const resultName = warmup ? "audio-warmup" : "preview-acceptance";
const voiceCache = p12 ? LESSON_NARRATION_CACHE : "r19-narration-v1";
const save = (file, value) =>
  writeFile(dir + "/" + file + ".json", JSON.stringify(value, null, 2) + "\n");
const preview = JSON.parse(
  await readFile(
    dir + (warmup ? "/initial_preview_inspect.json" : "/preview_inspect.json"),
    "utf8",
  ),
);
assert.equal(preview.target, "preview");
assert.equal(preview.readyState, "READY");
assert.match(
  preview.url,
  /^deutscher-kater-[a-z0-9-]+-mert-ks-projects\.vercel\.app$/,
);
const origin = "https://" + preview.url;
const supabase = "https://ivhuyfuzatwaptukcuck.supabase.co";
const login = await fetch(origin + "/login", {
  redirect: "manual",
  signal: AbortSignal.timeout(20000),
});
assert.equal(login.status, 200);
assert.ok(login.headers.get("content-security-policy")?.includes(supabase));
const corpus = JSON.parse(await readFile("content/r19/corpus.json", "utf8"));
const plans = new Map(
  corpus.topics.map((topic) => [
    topic.code,
    buildNarration({
      ...topic,
      diagrams: corpus.diagrams.filter((item) => item.topic_id === topic.id),
    }),
  ]),
);
const fingerprints = new Map(
  corpus.topics.map((topic) => [
    topic.code,
    createHash("sha256")
      .update(
        JSON.stringify([
          narrationRecipe,
          topic.id,
          topic.body_sha256,
          plans.get(topic.code),
        ]),
      )
      .digest("hex"),
  ]),
);
assert.equal(plans.size, 183);
const first = "R19-T-001";
const table = corpus.topics.find((t) => t.code === "R19-T-032");
const tableIds = new Set(
  table.nodes.filter((n) => n.kind === "table").map((n) => n.id),
);
const tablePart = plans
  .get(table.code)
  .findIndex((p) => p.fragments.some((f) => tableIds.has(f.anchor)));
assert.ok(tablePart >= 0);
const time = [...plans].find(
  ([code, parts]) =>
    code !== first &&
    code !== table.code &&
    parts.some((p) => /\b18[.:]30\b/u.test(p.text)),
);
const timePart = time[1].findIndex((p) => /\b18[.:]30\b/u.test(p.text));

const report = {
  status: "RUNNING",
  deployment: preview.id,
  origin,
  voiceCache,
  coverage: {
    topics: plans.size,
    parts: [...plans.values()].reduce((n, p) => n + p.length, 0),
    tables: corpus.topics
      .flatMap((t) => t.nodes)
      .filter((n) => n.kind === "table").length,
    diagrams: corpus.diagrams.length,
  },
  localCorpusSha256: createHash("sha256")
    .update(await readFile("content/r19/corpus.json"))
    .digest("hex"),
  ui: {},
  live: [],
};
const expect = assertions.configure({ timeout: 15000 });
const session = await previewSession();
const browser = await chromium.launch({ args: ["--mute-audio"] });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
});
await context.addInitScript(
  (theme) => localStorage.setItem("theme", theme),
  p12 ? "system" : "light",
);
await context.addCookies(
  session.cookies().map(({ name, value }) => ({
    name,
    value,
    url: origin + "/",
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
  })),
);
const page = await context.newPage();
const routePattern = "**/api/r19/narration";
const requestPath = "/api/r19/narration";
const speaker = () => page.getByRole("region", { name: "Sesli ders" });
const seen = new Map();
const requests = [];
let allowSecond = false;
const synthetic = Buffer.alloc(44 + 48000);
synthetic.write("RIFF");
synthetic.writeUInt32LE(synthetic.length - 8, 4);
synthetic.write("WAVEfmt ", 8);
synthetic.writeUInt32LE(16, 16);
synthetic.writeUInt16LE(1, 20);
synthetic.writeUInt16LE(1, 22);
synthetic.writeUInt32LE(24000, 24);
synthetic.writeUInt32LE(48000, 28);
synthetic.writeUInt16LE(2, 32);
synthetic.writeUInt16LE(16, 34);
synthetic.write("data", 36);
synthetic.writeUInt32LE(synthetic.length - 44, 40);
await page.route("**/__p11-silent.wav", (route) =>
  route.fulfill({ contentType: "audio/wav", body: synthetic }),
);
await page.route(routePattern, (route) => {
  const payload = route.request().postDataJSON();
  assert.deepEqual(Object.keys(payload).sort(), [
    "editionId",
    "part",
    "planId",
    "topicCode",
  ]);
  assert.match(payload.planId, /^[a-f0-9]{64}$/);
  assert.equal(
    payload.planId,
    fingerprints.get(payload.topicCode),
    "Hosted speech uses the exact frozen source and sequence",
  );
  seen.set(payload.topicCode, payload);
  requests.push(payload);
  if (payload.topicCode === first && payload.part === 1 && !allowSecond)
    return route.fulfill({
      status: 422,
      json: {
        code: "AUDIO_TEXT_MISMATCH",
        error: "Bu kısmın sesi ders metniyle eşleşmedi.",
      },
    });
  return route.fulfill({
    json: {
      audioUrl: origin + "/__p11-silent.wav",
      expiresIn: 600,
      mimeType: "audio/wav",
    },
  });
});

async function openLesson(code) {
  const res = await page.goto(origin + "/learn/" + code, {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });
  assert.equal(res?.status(), 200);
  assert.equal(new URL(page.url()).pathname, "/learn/" + code);
  await expect(
    speaker().getByRole("button", { name: "Dersi dinle" }),
  ).toBeVisible();
}
async function captured(code) {
  await openLesson(code);
  await speaker().getByRole("button", { name: "Dersi dinle" }).click();
  await expect.poll(() => seen.has(code)).toBe(true);
  const count = plans.get(code).length;
  await expect(
    speaker().getByText("Kısım 1 / " + count, { exact: true }),
  ).toBeVisible();
  await speaker().getByRole("button", { name: "Sesli dersi kapat" }).click();
}

async function audioFor(code, part) {
  const body = { ...seen.get(code), part };
  const start = performance.now();
  const response = await hostedFetch(session, origin, requestPath, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const value = await response.json();
  if (!response.ok)
    throw Error(
      code +
        " part " +
        part +
        " " +
        response.status +
        " " +
        (value.code ?? "UNKNOWN"),
    );
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.match(value.assetId, /^[a-f0-9]{64}$/);
  assert.equal(value.mimeType, "audio/wav");
  const url = new URL(value.audioUrl);
  assert.equal(url.origin, supabase);
  assert.ok(
    decodeURIComponent(url.pathname).includes(
      "/object/sign/audio-private/tts/" + voiceCache + "/",
    ),
  );
  const wav = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(25000),
  });
  assert.equal(wav.status, 200);
  const bytes = Buffer.from(await wav.arrayBuffer());
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(bytes.toString("ascii", 8, 12), "WAVE");
  assert.equal(bytes.readUInt32LE(24), 24000);
  assert.equal(bytes.readUInt16LE(22), 1);
  assert.equal(bytes.readUInt32LE(40), bytes.length - 44);
  assert.ok(bytes.length > 8000 && bytes.subarray(44).some((byte) => byte));
  const { data, error } = await session.admin
    .from("audio_assets")
    .select("provider,voice,output_format,byte_length,created_at")
    .eq("asset_id", value.assetId)
    .single();
  assert.equal(error, null);
  assert.equal(data.provider, "gemini-live");
  assert.equal(data.voice, "Kore");
  assert.equal(data.output_format, "wav-pcm16-mono-24000");
  assert.equal(Number(data.byte_length), bytes.length);
  if (
    p12 &&
    ((code === first && part === 1) ||
      (code === table.code && part === tablePart))
  ) {
    await mkdir("tmp/p12-prosody", { recursive: true, mode: 0o700 });
    await writeFile("tmp/p12-prosody/" + code + ".wav", bytes, { mode: 0o600 });
  }
  return {
    code,
    part: part + 1,
    wavSha256: createHash("sha256").update(bytes).digest("hex"),
    ms: Math.round(performance.now() - start),
    durationSeconds: Math.round(((bytes.length - 44) / 48000) * 10) / 10,
    createdAt: data.created_at,
  };
}

async function checkLayout() {
  const receipts = [];
  for (const [width, height, colorScheme] of [
    [320, 800, "light"],
    [390, 844, "light"],
    [768, 1024, "dark"],
    [1024, 768, "light"],
    [1440, 960, "dark"],
    [1920, 1080, "dark"],
  ]) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    await openLesson(table.code);
    await expect
      .poll(() =>
        page.locator("html").evaluate((el) => el.classList.contains("dark")),
      )
      .toBe(colorScheme === "dark");
    const start = speaker().getByRole("button", { name: "Dersi dinle" });
    await start.click();
    const close = speaker().getByRole("button", { name: "Sesli dersi kapat" });
    await expect(close).toBeFocused();
    const audio = speaker().locator("audio");
    await expect(audio).toBeVisible();
    await audio.evaluate((el) => el.pause());
    const speed = speaker().getByRole("combobox", { name: "Hız", exact: true });
    await speed.selectOption("0.8");
    await expect(audio).toHaveJSProperty("playbackRate", 0.8);
    const geometry = await page.evaluate(() => {
      const element = (selector) => {
        const el = document.querySelector(selector);
        if (!el) throw Error("Missing layout element " + selector);
        return el;
      };
      const rect = (selector) => element(selector).getBoundingClientRect();
      const near = (a, b) => Math.abs(a - b) <= 1;
      const main = rect(".r19-lesson");
      const track = rect(".r19-narration-player");
      const part = rect(".r19-narration-picker select");
      const speed = rect(".r19-narration-speed select");
      const bar = rect(".r19-narration-controls");
      const close = rect(".r19-narration-close");
      const back = rect(".r19-next-back");
      const forward = rect(".r19-next-forward");
      const column = [
        ".r19-lesson > .breadcrumbs",
        ".r19-lesson > .page-heading",
        ".r19-narration",
        ".r19-book",
        ".r19-reading-state",
        ".r19-goals",
        ".r19-tutor-link",
        ".r19-next",
      ].every((selector) => {
        const child = rect(selector);
        return near(main.left, child.left) && near(main.right, child.right);
      });
      const table = rect(".r19-table");
      const tableContained =
        table.left >= main.left - 1 && table.right <= main.right + 1;
      const outside =
        document.documentElement.scrollWidth > innerWidth + 1 ||
        element(".r19-lesson").scrollWidth >
          element(".r19-lesson").clientWidth + 1;
      return {
        column,
        tableContained,
        noHorizontalOverflow: !outside,
        controlsAligned:
          near(part.top, speed.top) &&
          near(part.height, speed.height) &&
          near(track.left, part.left) &&
          near(track.right, speed.right) &&
          near(track.left, bar.left) &&
          near(track.right, close.right) &&
          part.right < speed.left,
        touchSizes:
          part.height >= 44 &&
          speed.height >= 44 &&
          close.width >= 44 &&
          close.height >= 44,
        navigationAligned:
          innerWidth <= 700
            ? near(back.left, forward.left) &&
              near(back.right, forward.right) &&
              back.bottom < forward.top
            : near(back.top, forward.top) &&
              near(back.height, forward.height) &&
              near(back.width, forward.width),
      };
    });
    assert.ok(
      Object.values(geometry).every(Boolean),
      JSON.stringify({ width, geometry }),
    );
    if (width === 390 || width === 1440) {
      await page.screenshot({
        path: dir + "/layout-" + width + "-" + colorScheme + ".png",
      });
      const results = await new AxeBuilder({ page })
        .include(".r19-narration")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      assert.deepEqual(
        results.violations.map((item) => item.id),
        [],
      );
    }
    await close.click();
    await expect(start).toBeFocused();
    receipts.push({ width, height, colorScheme, ...geometry });
  }
  return receipts;
}

try {
  await openLesson(first);
  assert.equal(requests.length, 0, "No generation before a click");
  await speaker().getByRole("button", { name: "Dersi dinle" }).click();
  await expect(speaker().getByRole("alert")).toContainText("eşleşmedi");
  await expect(speaker().getByLabel("Dinleme kısmı")).toHaveValue("1");
  assert.ok(
    requests.every((r) => r.part <= 1),
    "Failed part must not be skipped",
  );
  if (!warmup) await page.screenshot({ path: dir + "/narration-mobile.png" });
  const axe = await new AxeBuilder({ page })
    .include(".r19-narration")
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  assert.deepEqual(
    axe.violations.map((v) => v.id),
    [],
  );
  allowSecond = true;
  await speaker().getByRole("button", { name: "Yeniden dene" }).click();
  await expect(speaker().getByText("Dersin sonuna geldin.")).toBeVisible();
  assert.deepEqual(
    [...new Set(requests.map((r) => r.part))],
    plans.get(first).map((_, i) => i),
  );
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  report.ui = {
    explicitStart: true,
    noSilentSkip: true,
    recovery: true,
    orderedThroughLast: true,
    mobile390: true,
    axe: true,
  };
  await captured(table.code);
  await captured(time[0]);
  if (p12 && !warmup) report.layout = await checkLayout();
  await page.unroute(routePattern);
  const targets = [
    ...plans.get(first).map((_, i) => [first, i]),
    [table.code, tablePart],
    [time[0], timePart],
  ];
  for (let i = 0; i < targets.length; i += 2) {
    const batch = await Promise.allSettled(
      targets.slice(i, i + 2).map(([code, part]) => audioFor(code, part)),
    );
    for (const x of batch) {
      if (x.status === "fulfilled") report.live.push(x.value);
      else (report.liveErrors ??= []).push(x.reason.message);
    }
    await save(resultName, report);
  }
  assert.deepEqual(report.liveErrors ?? [], [], "Required Live samples");
  const again = await audioFor(first, 0);
  assert.equal(again.wavSha256, report.live[0].wavSha256);
  assert.equal(again.createdAt, report.live[0].createdAt);
  report.cache = {
    sha256Identical: true,
    timestampUnchanged: true,
    ms: again.ms,
  };
  await page.setViewportSize({ width: 1440, height: 960 });
  await openLesson(first);
  await speaker().getByRole("button", { name: "Dersi dinle" }).click();
  await expect
    .poll(() =>
      speaker()
        .locator("audio")
        .evaluate((el) => !el.paused && el.readyState >= 2),
    )
    .toBe(true);
  report.ui.mutedRealPlayback = true;
  if (!warmup) await page.screenshot({ path: dir + "/narration-desktop.png" });
  await speaker().getByRole("button", { name: "Sesli dersi kapat" }).click();
  await expect(
    speaker().getByRole("button", { name: "Dersi dinle" }),
  ).toBeVisible();
  assert.ok(
    await speaker()
      .locator("audio")
      .evaluate((el) => el.paused && !el.getAttribute("src")),
  );
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = error.message;
  throw error;
} finally {
  await save(resultName, report);
  console.log(
    JSON.stringify({
      status: report.status,
      coverage: report.coverage,
      ui: report.ui,
      live: report.live.length,
      error: report.error,
      liveErrors: report.liveErrors,
    }),
  );
  await browser.close();
  await session.signOut();
}
