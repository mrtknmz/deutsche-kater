import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { parseEnv } from "node:util";
const p19 = process.argv.includes("--p19");
const p18 = p19 || process.argv.includes("--p18");
const dir = p19
  ? "artifacts/r19/P19/"
  : p18
    ? "artifacts/r19/P18/"
    : "artifacts/r19/P17/";
const pilot = dir + "pilot/";
const baseline = JSON.parse(
  await readFile(
    p19
      ? "artifacts/r19/P18/r2-live.json"
      : p18
        ? "artifacts/r19/P17/r2-live.json"
        : "artifacts/r19/P16/r2-live.json",
    "utf8",
  ),
);
const origin = baseline.origin;
const bucket = "deutscher-kater-lesson-audio";
assert.equal(baseline.bucket, bucket);
assert.equal(
  origin,
  "https://deutscher-kater-recordings.mrtknmz09.workers.dev",
);
assert.equal(
  process.env.CLOUDFLARE_ACCOUNT_ID,
  "1a0c90df79552c518d3889f04ac2e7b6",
);
const wrangler = process.argv[2];
assert.ok(wrangler?.endsWith("/node_modules/wrangler/bin/wrangler.js"));
const { DK_PROXY_SHARED_SECRET: secret } = parseEnv(
  await readFile(".env.r19-gateway.local", "utf8"),
);
assert.ok(secret?.length >= 32);
const key = createHmac("sha256", secret)
  .update("dk-proxy/lesson-recording-key-v1")
  .digest();
const proof = { status: "PASS", private: true, bucket, origin, recordings: [] };
const sha = (b) => createHash("sha256").update(b).digest("hex");
const request = (url, init = {}) =>
  fetch(url, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
for (const code of ["R19-T-001", "R19-T-032"]) {
  const row = JSON.parse(await readFile(pilot + code + ".json", "utf8"));
  const old = JSON.parse(
    await readFile(
      (p18 ? "artifacts/r19/P17/pilot/" : "artifacts/r19/P15/pilot/") +
        code +
        ".json",
      "utf8",
    ),
  );
  const mp3 = await readFile(pilot + code + ".mp3");
  assert.equal(row.status, "PASS");
  assert.equal(
    row.profile,
    p19 ? "r19-narration-v6" : p18 ? "r19-narration-v5" : "r19-narration-v4",
  );
  assert.equal(row.model, "gemini-3.8-live");
  assert.equal(row.planId, old.planId);
  if (p19) {
    assert.equal(row.sourceV4AssetId, old.assetId);
    assert.equal(row.exactSamplesOutsideTurkishEdits, true);
    assert.equal(row.identicalTotalTiming, true);
    assert.ok(row.edits.length > 0);
  }
  assert.match(row.assetId, /^[0-9a-f]{64}$/u);
  assert.notEqual(row.assetId, old.assetId);
  assert.equal(row.path, "tts/r19-lesson-mp3-v1/" + row.assetId + ".mp3");
  assert.equal(sha(mp3), row.mp3Sha256);
  const upload = spawnSync(
    process.execPath,
    [
      wrangler,
      "r2",
      "object",
      "put",
      bucket + "/" + row.path,
      "--remote",
      "--file",
      pilot + code + ".mp3",
      "--content-type",
      "audio/mpeg",
      "--cache-control",
      "private, no-store",
    ],
    {
      encoding: "utf8",
      timeout: 45000,
      env: {
        ...process.env,
        WRANGLER_LOG_SANITIZE: "true",
        WRANGLER_SEND_METRICS: "false",
      },
    },
  );
  assert.equal(upload.status, 0, "R2 upload failed for " + code);
  const path = origin + "/r19/" + row.assetId + ".mp3";
  const signed = (expires) => {
    const sig = createHmac("sha256", key)
      .update("dk-lesson-v1\n" + row.assetId + "\n" + expires)
      .digest("hex");
    return path + "?expires=" + expires + "&sig=" + sig;
  };
  const now = Math.floor(Date.now() / 1000);
  const link = signed(now + 90);
  assert.equal((await request(path)).status, 401);
  assert.equal((await request(signed(now - 30))).status, 401);
  const head = await request(link, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-type"), "audio/mpeg");
  assert.equal(Number(head.headers.get("x-recording-bytes")), mp3.length);
  const range = await request(link, { headers: { Range: "bytes=0-4095" } });
  assert.equal(range.status, 206);
  assert.deepEqual(
    Buffer.from(await range.arrayBuffer()),
    mp3.subarray(0, 4096),
  );
  const all = await request(link);
  assert.equal(all.status, 200);
  assert.equal(sha(Buffer.from(await all.arrayBuffer())), row.mp3Sha256);
  proof.recordings.push({
    code,
    profile: row.profile,
    ...(p19
      ? { turkishRepairs: row.edits.length, preservedV4Speech: true }
      : {}),
    assetId: row.assetId,
    priorAssetExcluded: true,
    seconds: row.seconds,
    sha256: row.mp3Sha256,
    anonymousDenied: true,
    rangeVerified: true,
  });
  console.log("Private recording verified", row.profile, code);
}
await writeFile(dir + "r2-live.json", JSON.stringify(proof, null, 2) + "\n");
