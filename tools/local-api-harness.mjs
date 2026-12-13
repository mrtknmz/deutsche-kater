// Test-only: real PostgreSQL + real PostgREST; minimal synthetic Auth verifier.
// This file is excluded from deployments. It does not emulate hosted GoTrue behavior.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { writeFile, mkdir } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import pg from "pg";

if (!process.env.SUPABASE_DB_URL?.includes("@127.0.0.1:"))
  throw new Error("Only the isolated loopback test database is allowed.");
const db = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
await db.connect();
const users = (
  await db.query(
    "select id,email from auth.users where email like '%@example.test'",
  )
).rows;
if (users.length !== 3) throw new Error("Expected synthetic Auth fixtures.");
await db.end();
const secret = randomBytes(48).toString("hex");
const key = new TextEncoder().encode(secret);
const api = createServer(async (req, res) => {
  try {
    const path = req.url ?? "/";
    if (path.startsWith("/auth/v1/.well-known/jwks.json")) {
      res.setHeader("Content-Type", "application/json");
      res.end('{"keys":[]}');
      return;
    }
    if (path.startsWith("/auth/v1/logout")) {
      res.statusCode = 204;
      res.end();
      return;
    }
    if (path.startsWith("/auth/v1/user")) {
      const token = req.headers.authorization?.replace(/^Bearer /i, "");
      const { payload } = await jwtVerify(token ?? "", key);
      const user = users.find((u) => u.id === payload.sub);
      if (!user) throw new Error("Invalid identity");
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          id: user.id,
          aud: "authenticated",
          role: "authenticated",
          email: user.email,
          created_at: "2026-09-10T00:00:00Z",
          app_metadata: { provider: "email" },
          user_metadata: {},
        }),
      );
      return;
    }
    if (path.startsWith("/auth/")) {
      res.statusCode = 401;
      res.setHeader("Content-Type", "application/json");
      res.end(
        '{"message":"Synthetic harness: password login is not implemented","code":"invalid_credentials"}',
      );
      return;
    }
    if (path.startsWith("/rest/v1/")) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const requestBody = Buffer.concat(chunks);
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers))
        if (
          value &&
          !["host", "connection", "content-length", "accept-encoding"].includes(
            name,
          )
        )
          headers.set(name, Array.isArray(value) ? value.join(",") : value);
      const upstream = await fetch(
        `http://127.0.0.1:${restPort}${path.slice("/rest/v1".length)}`,
        {
          method: req.method,
          headers,
          body: requestBody.length ? requestBody : undefined,
        },
      );
      res.statusCode = upstream.status;
      upstream.headers.forEach((value, name) => {
        if (
          ![
            "content-encoding",
            "transfer-encoding",
            "content-length",
            "connection",
          ].includes(name)
        )
          res.setHeader(name, value);
      });
      res.end(Buffer.from(await upstream.arrayBuffer()));
      return;
    }
    res.statusCode = 404;
    res.end();
  } catch {
    res.statusCode = 401;
    res.setHeader("Content-Type", "application/json");
    res.end('{"message":"Unauthorized","code":"invalid_jwt"}');
  }
});
await new Promise((resolve) => api.listen(0, "127.0.0.1", resolve));
const apiPort = api.address().port;
const reserve = createServer();
await new Promise((resolve) => reserve.listen(0, "127.0.0.1", resolve));
const restPort = reserve.address().port;
await new Promise((resolve) => reserve.close(resolve));
const config = `db-uri = "${process.env.SUPABASE_DB_URL}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${secret}"\nserver-host = "127.0.0.1"\nserver-port = ${restPort}\nlog-level = "error"\n`;
const confPath = "/tmp/deutsche-kater-postgrest/test.conf";
await writeFile(confPath, config, { mode: 0o600 });
const child = spawn("/tmp/deutsche-kater-postgrest/postgrest", [confPath], {
  env: {
    ...process.env,
    DYLD_FALLBACK_LIBRARY_PATH:
      "/tmp/deutsche-kater-pg-client/pgserver/pginstall/lib",
  },
  stdio: ["ignore", "ignore", "ignore"],
});
child.on("exit", (code) => {
  if (code) console.error("PostgREST test service stopped.");
});
const sign = async (role, sub) =>
  new SignJWT({ role, ...(sub ? { sub } : {}) })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt()
    .setExpirationTime("8h")
    .sign(key);
const env = {
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${apiPort}`,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: await sign("anon"),
  SUPABASE_SERVICE_ROLE_KEY: await sign("service_role"),
  E2E_BASE_URL: "http://127.0.0.1:3100",
};
for (const user of users)
  env[`E2E_${user.email.split("@")[0].toUpperCase()}_TOKEN`] = await sign(
    "authenticated",
    user.id,
  );
await writeFile(
  ".env.e2e.local",
  Object.entries(env)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n") + "\n",
  { mode: 0o600 },
);
await mkdir("artifacts/local-runtime", { recursive: true });
await writeFile(
  "artifacts/local-runtime/harness.json",
  JSON.stringify(
    {
      postgrest: "14.18",
      postgres: "17.10",
      apiPort,
      restPort,
      auth: "synthetic signed-token verifier; hosted Supabase Auth NOT tested",
    },
    null,
    2,
  ),
);
for (let i = 0; i < 50; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${restPort}/`);
    if (r.status) {
      console.log(
        "LOCAL_API_READY: real PostgreSQL/PostgREST; synthetic Auth fixtures only.",
      );
      break;
    }
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 100));
}
function stop() {
  child.kill("SIGTERM");
  api.close(() => process.exit(0));
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
