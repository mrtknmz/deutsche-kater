import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const p19 = process.argv.includes("--p19");
const p18 = p19 || process.argv.includes("--p18");
const finalP18 = p18 && process.argv.includes("--final-logo");
const p17 = p18 || process.argv.includes("--p17");
const p16 = p17 || process.argv.includes("--p16");
const p15 = p16 || process.argv.includes("--p15");
const p14 = p15 || process.argv.includes("--p14");
const p13 = p14 || process.argv.includes("--p13");
const p12 = p13 || process.argv.includes("--p12");
const p11 = p12 || process.argv.includes("--p11");
const p10 = p11 || process.argv.includes("--p10");
const folder =
  "artifacts/r19/" +
  (p19
    ? "P19"
    : p18
      ? "P18"
      : p17
        ? "P17"
        : p16
          ? "P16"
          : p15
            ? "P15"
            : p14
              ? "P14"
              : p13
                ? "P13"
                : p12
                  ? "P12"
                  : p11
                    ? "P11"
                    : p10
                      ? "P10"
                      : "P9");
const read = async (file) =>
  JSON.parse(await readFile(folder + "/" + file + ".json", "utf8"));
const save = async (file, data) =>
  writeFile(
    folder + "/" + file + ".json",
    JSON.stringify(data, null, 2) + "\n",
  );
const r2 = p16 ? await read("r2-live") : null;
const inspect = await read(
  finalP18 ? "final_production_inspect" : "production_inspect",
);
assert.equal(inspect.readyState, "READY");
assert.equal(inspect.target, "production");
assert.match(
  inspect.url,
  /^deutscher-kater-[a-z0-9-]+-mert-ks-projects\.vercel\.app$/,
);
const detached = "https://" + inspect.url;
const prodSupabase = "https://fjjkjjupkbbdfsmunmxh.supabase.co";
const vercel = "https://deutscher-kater.vercel.app";
const pages = "https://deutscher-kater.pages.dev";

const request = (url, init = {}) =>
  fetch(url, {
    ...init,
    redirect: "manual",
    signal: AbortSignal.timeout(20000),
  });

async function check(origin) {
  const login = await request(origin + "/login");
  assert.equal(login.status, 200, origin);
  assert.ok(
    login.headers.get("content-security-policy")?.includes(prodSupabase),
    "Production binding",
  );
  if (r2)
    assert.ok(
      login.headers.get("content-security-policy")?.includes(r2.origin),
      "R2 media origin bound",
    );
  const html = await login.text();
  assert.ok(
    (p10
      ? html.includes("Deutscher Kater") &&
        !html.includes("Deutsch Wiederholung")
      : html.includes("Deutsch Wiederholung") && html.includes("Masterbook")) &&
      (p17
        ? /Giriş[\s<]/u.test(html) && !html.includes(">Giriş yap<")
        : html.includes("Giriş yap")),
    "New sign-in design",
  );
  const paths = [
    ...new Set(
      html.match(
        /\/_next\/static\/(?:immutable\/)?chunks\/[A-Za-z0-9._~%/-]+\.css/g,
      ),
    ),
  ].sort();
  assert.ok(paths.length > 0, "Production stylesheet");
  const styles = await Promise.all(
    paths.map(async (path) => {
      const css = await request(origin + path);
      assert.equal(css.status, 200);
      assert.match(css.headers.get("content-type") ?? "", /text\/css/);
      return {
        path,
        sha256: createHash("sha256")
          .update(Buffer.from(await css.arrayBuffer()))
          .digest("hex"),
      };
    }),
  );
  const guarded = await request(origin + "/progress");
  assert.equal(guarded.status, 307);
  const location = new URL(guarded.headers.get("location"), origin);
  assert.equal(location.origin, origin);
  assert.equal(location.pathname, "/login");

  const audio = await request(origin + "/api/translate/audio", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ text: "Tisch", language: "de" }),
  });
  assert.equal(audio.status, 401, origin + " audio authorization");
  assert.equal((await audio.json()).code, "LOGIN_REQUIRED");
  if (p11) {
    const narration = await request(origin + "/api/r19/narration", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(narration.status, 401, origin + " narration authorization");
    assert.equal((await narration.json()).code, "LOGIN_REQUIRED");
  }
  let wave;
  if (p15) {
    const art = await request(
      origin + (p17 ? "/login-yanki.svg" : "/login-dalga-boyu.svg"),
    );
    assert.equal(art.status, 200);
    assert.match(art.headers.get("content-type") ?? "", /image\/svg/);
    wave = createHash("sha256")
      .update(Buffer.from(await art.arrayBuffer()))
      .digest("hex");
    const history = await request(origin + "/api/tutor/history", {
      method: "DELETE",
      headers: { origin, "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(history.status, 401);
    assert.equal((await history.json()).code, "LOGIN_REQUIRED");
  }
  return {
    origin,
    ...(p15 ? { wave, historyAnonymous: 401 } : {}),
    ...(r2 ? { r2MediaOrigin: true } : {}),
    ...(p11 ? { narrationAnonymous: 401 } : {}),
    login: login.status,
    guardedProgress: guarded.status,
    audioAnonymous: audio.status,
    styles,
  };
}

const current = await read("prepromote_alias");
assert.equal(
  current.id,
  p19
    ? "dpl_GUkVz9b63fjL4NQv1KE2o9feubvn"
    : p18
      ? "dpl_GRzbB4WgYE5odgGwoViMpGbSqDLn"
      : p17
        ? "dpl_FBiNAdNYYZEAJvjNq9AYJZc6joKJ"
        : p16
          ? "dpl_3Pmia3f7fCjv6ZBPofCUkhELSfbb"
          : p15
            ? "dpl_5am4FLux13cMfJrhrq7APQuhVgWc"
            : p14
              ? "dpl_CU288D88kxN4xjhucrGiY9zu7HCR"
              : p13
                ? "dpl_DRiYkaJyhT5PKgd58ysxj7ZHVnhS"
                : p12
                  ? "dpl_8ce7bXfzK67YBPzn1sFkdtLdbZuq"
                  : p11
                    ? "dpl_2wwprzp2z6LB7BPj6ESGVBEdwHVy"
                    : p10
                      ? "dpl_FNt7H9iZX5MpoKgS2ZWqrGAR6PSG"
                      : "dpl_6hR8wJXd8euLrUscYejBZhkLXd6b",
);
if (process.argv.includes("--detached")) {
  const checked = await check(detached);
  const receipt = {
    status: "PASS",
    candidate: inspect.id,
    rollback: current.id,
    checked,
  };
  await save(
    finalP18
      ? "final_detached_production_preflight"
      : "detached_production_preflight",
    receipt,
  );
  console.log(JSON.stringify(receipt));
} else {
  const before = await read(
    finalP18
      ? "final_detached_production_preflight"
      : "detached_production_preflight",
  );
  const active = await read("canonical_alias");
  assert.equal(active.id, inspect.id);
  assert.equal(before.candidate, inspect.id);
  const checks = await Promise.all([check(vercel), check(pages)]);
  for (const host of checks) {
    assert.deepEqual(host.styles, before.checked.styles);
    if (p15) assert.equal(host.wave, before.checked.wave);
  }
  const receipt = {
    status: "PASS",
    deployment: inspect.id,
    styleParity: true,
    checks,
  };
  await save("public_production", receipt);
  console.log(JSON.stringify(receipt));
}
