import { spawn } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { resolve, basename } from "node:path";
const files = process.argv.slice(2);
if (!process.env.SUPABASE_DB_URL || !files.length)
  throw new Error("Provide a database environment and SQL file paths.");
for (const file of files)
  if (!resolve(file).startsWith(resolve("database") + "/"))
    throw new Error("Only project database files are accepted.");
const client =
  process.env.PSQL_BIN ||
  (existsSync("/tmp/deutsche-kater-pg-client/pgserver/pginstall/bin/psql")
    ? "/tmp/deutsche-kater-pg-client/pgserver/pginstall/bin/psql"
    : "psql");
await mkdir("artifacts/db-test-results", { recursive: true });
const filename = `artifacts/db-test-results/${new Date().toISOString().replaceAll(":", "-")}-${basename(files[0])}.log`;
const log = createWriteStream(filename, { mode: 0o600 });
const child = spawn(
  client,
  [
    process.env.SUPABASE_DB_URL,
    "-X",
    "-v",
    "ON_ERROR_STOP=1",
    "-v",
    `mert_uuid=${process.env.MERT_AUTH_UUID ?? ""}`,
    "-v",
    `kardelen_uuid=${process.env.KARDELEN_AUTH_UUID ?? ""}`,
    ...files.flatMap((f) => ["-f", f]),
  ],
  { env: process.env },
);
let tail = "";
for (const stream of [child.stdout, child.stderr])
  stream.on("data", (chunk) => {
    log.write(chunk);
    tail = (tail + chunk).slice(-2200);
  });
child.on("error", () => {
  console.error("PostgreSQL client could not start.");
  process.exitCode = 1;
});
child.on("exit", (code) => {
  log.end();
  // A connection error can contain user/server details. Do not print it.
  console.log(JSON.stringify({ files, exitCode: code, log: filename }));
  if (code !== 2)
    console.log(
      tail.replaceAll(process.env.SUPABASE_DB_URL, "[redacted connection]"),
    );
  process.exitCode = code ?? 1;
});
