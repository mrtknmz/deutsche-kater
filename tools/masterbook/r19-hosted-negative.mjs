import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
const deployment = JSON.parse(
  await readFile(
    "artifacts/r19/P6/vercel_preview_inspection_latest.json",
    "utf8",
  ),
);
assert.equal(deployment.readyState, "READY");
assert.equal(deployment.target, "preview");
const vercel = new URL(
  deployment.url.startsWith("https:")
    ? deployment.url
    : "https://" + deployment.url,
).origin;
const pages = "https://r19-acceptance.deutscher-kater.pages.dev";
const results = [];
let failed = false;
async function check(host, name, action) {
  try {
    const details = await action();
    results.push({ host, name, status: "PASS", ...details });
  } catch (error) {
    failed = true;
    results.push({
      host,
      name,
      status: "FAIL",
      reason: String(error.message).slice(0, 180),
    });
  }
}
async function request(host, path, init = {}) {
  return fetch(host + path, {
    ...init,
    redirect: "manual",
    signal: AbortSignal.timeout(20000),
  });
}
for (const host of [vercel, pages]) {
  await check(
    host,
    "Private reader redirects to login on the same public host",
    async () => {
      const response = await request(host, "/curriculum");
      assert.equal(response.status, 307);
      assert.equal(
        new URL(response.headers.get("location"), host).href,
        host + "/login",
      );
      assert.match(response.headers.get("cache-control"), /no-store/);
      return { http_status: response.status };
    },
  );
  await check(host, "Login and source project CSP are available", async () => {
    const response = await request(host, "/login");
    assert.equal(response.status, 200);
    assert.match(
      response.headers.get("content-security-policy"),
      /https:\/\/ivhuyfuzatwaptukcuck\.supabase\.co/,
    );
    await response.body?.cancel();
    return { http_status: response.status };
  });
  for (const path of ["/api/r19/search?q=Dativ", "/api/tutor"]) {
    await check(
      host,
      "Anonymous source/AI request denied: " + path,
      async () => {
        const response = await request(
          host,
          path,
          path.includes("tutor")
            ? {
                method: "POST",
                headers: { Origin: host, "Content-Type": "application/json" },
                body: "{}",
              }
            : {},
        );
        assert.equal(response.status, 401);
        const data = await response.json();
        assert.equal(data.code, "LOGIN_REQUIRED");
        return { http_status: response.status, error_code: data.code };
      },
    );
  }
  const payload = {
    email: "r19-nonexistent-smoke@example.invalid",
    password: "Synthetic-invalid-R19-password-only",
  };
  await check(
    host,
    "Public Origin is accepted, real Supabase Auth rejects the synthetic nonexistent account",
    async () => {
      const response = await request(host, "/api/auth/login", {
        method: "POST",
        headers: { Origin: host, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      assert.equal(response.status, 401);
      const data = await response.json();
      assert.equal(data.code, "LOGIN_FAILED");
      return {
        http_status: response.status,
        error_code: data.code,
        no_genuine_session_created: true,
      };
    },
  );
  await check(
    host,
    "Cross-origin login rejected before any password attempt",
    async () => {
      const response = await request(host, "/api/auth/login", {
        method: "POST",
        headers: {
          Origin: "https://attacker.invalid",
          "Content-Type": "application/json",
          "x-dk-proxy-token": "synthetic-forged-token",
          "x-dk-public-origin": "https://attacker.invalid",
        },
        body: JSON.stringify(payload),
      });
      assert.equal(response.status, 403);
      const data = await response.json();
      return { http_status: response.status, error_code: data.code };
    },
  );
  await check(
    host,
    "Brand image bytes are served through the same host",
    async () => {
      const response = await request(host, "/logo-deutscher-kater.png");
      assert.equal(response.status, 200);
      assert.match(response.headers.get("content-type"), /image\/png/);
      const bytes = (await response.arrayBuffer()).byteLength;
      assert.ok(bytes > 1000);
      return { http_status: response.status, bytes };
    },
  );
}
const receipt = {
  status: failed ? "FAIL" : "PASS",
  deployment_id: deployment.id,
  scope:
    "Actual Vercel and Pages Preview HTTP; anonymous guards, same-origin login route, failed synthetic Auth, redirects and static asset transport only. No positive Auth, genuine session cookie refresh, visual UI, AI generation, audio playback, source activation or Production proof.",
  checks: results,
  source_activated: false,
  production_published: false,
};
await writeFile(
  "artifacts/r19/P6/hosted_negative_receipt.json",
  JSON.stringify(receipt, null, 2) + "\n",
);
console.log(
  JSON.stringify({
    status: receipt.status,
    checks: results.length,
    failed: results.filter((x) => x.status === "FAIL"),
  }),
);
if (failed) process.exitCode = 1;
