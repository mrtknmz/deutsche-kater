import EmbeddedPostgres from "embedded-postgres";
import { randomBytes } from "node:crypto";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";

const listener = createServer();
await new Promise((resolve) => listener.listen(0, "127.0.0.1", resolve));
const port = listener.address().port;
await new Promise((resolve) => listener.close(resolve));
const password = randomBytes(32).toString("hex");
const directory = await mkdtemp(join(tmpdir(), "deutsche-kater-postgres-"));
const postgres = new EmbeddedPostgres({
  databaseDir: directory,
  user: "postgres",
  password,
  port,
  persistent: true,
  postgresFlags: ["-h", "127.0.0.1", "-c", "log_statement=none"],
  onLog: () => {},
  onError: () => {},
});
await postgres.initialise();
await postgres.start();
await postgres.createDatabase("deutsche_kater_test");
const client = postgres.getPgClient("deutsche_kater_test");
await client.connect();
await client.query(`
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users(id uuid primary key, email text, created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),
    nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
  create function auth.role() returns text language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),
    nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role') $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid(),auth.role() to anon, authenticated, service_role;
  insert into auth.users(id,email) values
  ('11111111-1111-4111-8111-111111111111','mert@example.test'),
  ('22222222-2222-4222-8222-222222222222','kardelen@example.test'),
  ('33333333-3333-4333-8333-333333333333','nonmember@example.test');
`);
await client.end();
await writeFile(
  ".env.test.local",
  [
    `SUPABASE_DB_URL=postgresql://postgres:${password}@127.0.0.1:${port}/deutsche_kater_test`,
    "MERT_AUTH_UUID=11111111-1111-4111-8111-111111111111",
    "KARDELEN_AUTH_UUID=22222222-2222-4222-8222-222222222222",
  ].join("\n") + "\n",
  { mode: 0o600 },
);
await mkdir("artifacts/db-test-results", { recursive: true });
await writeFile(
  "artifacts/db-test-results/local-environment.json",
  JSON.stringify(
    {
      postgres: "17.10",
      environment: "isolated native PostgreSQL; synthetic Auth fixtures",
      port,
      directory,
      hostedSupabase: false,
    },
    null,
    2,
  ),
);
console.log(
  "LOCAL_POSTGRES_READY: isolated PostgreSQL 17.10, synthetic identities, loopback only.",
);
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await postgres.stop();
  process.exit(0);
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
setInterval(() => {}, 30_000);
