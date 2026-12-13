/* Starts the authorized detached release operation, keeping its short-lived capability in RAM. */
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as wait } from "node:timers/promises";
import { build } from "esbuild";

const cwd = process.cwd();
const verifyOnly = process.argv.includes("--verify-only");
const healthOp = verifyOnly ? "health" : "probe";
const allowed = verifyOnly
  ? ["health", "verify-vercel", "verify-pages"]
  : ["probe", "purge", "smoke-vercel", "smoke-pages"];
const project = "prj_yk9ejseslsbus7QMwuLTxJIZ0lIJ";
const vc =
  "/Users/mert/.npm/_npx/624bc71218319a47/node_modules/vercel/dist/vc.js";
const qa = process.env.DK_RELEASE_QA_ID;
assert.match(qa ?? "", /^[a-f0-9-]{36}$/);
const manifest = JSON.parse(await readFile(".vercel/project.json", "utf8"));
assert.equal(manifest.projectId, project);
const bank = JSON.parse(
  await readFile("content/r19/activities.authoring.json", "utf8"),
);
const entry = bank.items.find(
  (x) => x.kind === "open_feedback" && x.objective_code === "R19-O-001",
);
assert.ok(entry && /^[0-9a-f]{64}$/.test(entry.content_sha256));
const activity = {
  code: entry.code,
  objective_id: entry.objective_id,
  content_sha256: entry.content_sha256,
};
const base = await mkdtemp(join(tmpdir(), "dk-r19-release-"));
await chmod(base, 0o700);
const f = join(base, ".vercel/output/functions/api/r19-release-operation.func");
await mkdir(f, { recursive: true });
await writeFile(
  join(base, ".vercel/project.json"),
  JSON.stringify({
    projectId: project,
    orgId: manifest.orgId,
    projectName: manifest.projectName,
  }),
);
if (verifyOnly) {
  await mkdir(join(base, "api"));
  await mkdir(join(base, "public"));
  await writeFile(
    join(base, "package.json"),
    JSON.stringify({
      private: true,
      type: "module",
      engines: { node: "24.x" },
    }),
  );
  await writeFile(
    join(base, "vercel.json"),
    JSON.stringify({
      framework: null,
      installCommand: "",
      buildCommand: "",
      outputDirectory: "public",
      regions: ["fra1"],
      functions: { "api/r19-release-operation.mjs": { maxDuration: 180 } },
    }),
  );
  await writeFile(
    join(base, "api/r19-release-operation.mjs"),
    'import core from "../core.cjs";\nexport default core.default;\n',
  );
} else {
  await writeFile(join(base, ".vercel/output/config.json"), '{"version":3}');
  await writeFile(
    join(f, ".vc-config.json"),
    JSON.stringify({
      runtime: "nodejs24.x",
      handler: "index.js",
      launcherType: "Nodejs",
      maxDuration: 180,
    }),
  );
  await writeFile(
    join(f, "index.js"),
    'module.exports = require("./core.cjs").default;\n',
  );
}
const key = randomBytes(32).toString("hex");
const expires = Date.now() + 45 * 60 * 1000;
await build({
  entryPoints: [join(cwd, "tools/masterbook/r19-release-operation.mjs")],
  outfile: join(verifyOnly ? base : f, "core.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node24",
  minifySyntax: true,
  define: {
    "process.env.DK_RELEASE_QA_BUILD": JSON.stringify(qa),
    "process.env.DK_RELEASE_ACTIVITY_BUILD": JSON.stringify(
      JSON.stringify(activity),
    ),
    "process.env.DK_RELEASE_HASH_BUILD": JSON.stringify(
      createHash("sha256").update(key).digest("hex"),
    ),
    "process.env.DK_RELEASE_EXPIRY_BUILD": JSON.stringify(String(expires)),
    "process.env.DK_RELEASE_VERIFY_ONLY_BUILD": JSON.stringify(
      verifyOnly ? "1" : "0",
    ),
  },
});
function cli(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [vc, ...args], {
      cwd: base,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (value) => {
      stdout += value;
    });
    child.stderr.on("data", (value) => {
      if (stderr.length < 25000) stderr += value;
    });
    child.on("error", () => reject(Error("vercel CLI failed to start")));
    child.on("close", (code) => {
      if (code !== 0) {
        const safe = stderr.match(/Error: [^\n]{1,220}/)?.[0] ?? "unknown";
        return reject(Error("Vercel " + args[0] + " failed: " + safe));
      }
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(Error("Vercel " + args[0] + " invalid JSON"));
      }
    });
  });
}
const submission = await cli([
  "deploy",
  ...(verifyOnly ? ["--project", project] : ["--prebuilt"]),
  "--prod",
  "--skip-domain",
  "--yes",
  "--no-wait",
  "--json",
]);
const id = submission.deployment?.id;
assert.match(id ?? "", /^dpl_[A-Za-z0-9]+$/);
console.log(JSON.stringify({ submitted: id, aliasesAssigned: false }));
let d;
const readyUntil = Date.now() + 6 * 60 * 1000;
while (Date.now() < readyUntil) {
  try {
    d = await cli(["inspect", id, "--json"]);
  } catch {
    await wait(2500);
    continue;
  }
  if (d.readyState === "READY") break;
  if (["ERROR", "CANCELED"].includes(d.readyState))
    throw Error("Release operation deployment " + d.readyState);
  await wait(3000);
}
assert.equal(d.id, id);
assert.equal(d.readyState, "READY");
assert.equal(d.target, "production");
assert.match(
  d.url,
  /^deutscher-kater-[a-z0-9]+-mert-ks-projects\.vercel\.app$/,
);
const endpoint = "https://" + d.url + "/api/r19-release-operation";
async function operation(op, includeKey = true) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "x-dk-release-operation": op,
      ...(includeKey ? { "x-dk-release-key": key } : {}),
    },
    redirect: "error",
    signal: AbortSignal.timeout(185000),
  });
  const data = await response.json();
  return { http: response.status, ...data };
}
const probe = await operation(healthOp);
const negative = await operation(healthOp, false);
assert.equal(probe.status, "PASS");
assert.equal(negative.http, 404);
await writeFile(
  join(
    cwd,
    "artifacts/r19/P7",
    verifyOnly
      ? "reader_verifier_preflight.json"
      : "release_operation_preflight.json",
  ),
  JSON.stringify(
    {
      scope: verifyOnly
        ? "Detached Vercel Production; genuine QA verification only"
        : "Detached Vercel Production release operation; canonical domains unchanged; Storage probe only",
      deploymentId: id,
      expiresAt: new Date(expires).toISOString(),
      probe,
      unauthenticated: negative.http,
    },
    null,
    2,
  ) + "\n",
);
console.log(
  JSON.stringify({
    detached: id,
    expiresAt: new Date(expires).toISOString(),
    probe,
    unauthenticated: negative.http,
  }),
);
const socket = join(base, "c");
let busy = false;
const control = createServer(async (req, res) => {
  res.setHeader("content-type", "application/json");
  const op = req.url?.slice(1);
  if (req.method !== "POST" || !allowed.includes(op)) {
    res.statusCode = 404;
    return res.end('{"status":"NOT_FOUND"}');
  }
  if (busy) {
    res.statusCode = 409;
    return res.end('{"status":"BUSY"}');
  }
  busy = true;
  try {
    const result = await operation(op);
    res.statusCode = result.http;
    res.end(JSON.stringify(result));
  } catch {
    res.statusCode = 502;
    res.end('{"status":"BRIDGE_TRANSPORT_ERROR"}');
  } finally {
    busy = false;
  }
});
await new Promise((resolve) => control.listen(socket, resolve));
await chmod(socket, 0o600);
console.log(JSON.stringify({ socket }));
const stop = async () => {
  control.close();
  await rm(base, { recursive: true, force: true });
  process.exit(0);
};
setTimeout(stop, Math.max(0, expires - Date.now())).unref();
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
