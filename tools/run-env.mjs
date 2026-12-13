import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { spawn } from "node:child_process";
const args = process.argv.slice(2);
const separator = args.indexOf("--");
if (separator < 0)
  throw new Error(
    "Usage: node tools/run-env.mjs ENV_FILES... -- COMMAND ARGS...",
  );
const env = { ...process.env, NEXT_TELEMETRY_DISABLED: "1" };
for (const path of args.slice(0, separator))
  Object.assign(env, parseEnv(readFileSync(path, "utf8")));
const child = spawn(args[separator + 1], args.slice(separator + 2), {
  env,
  stdio: "inherit",
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
process.on("SIGTERM", () => child.kill("SIGTERM"));
process.on("SIGINT", () => child.kill("SIGINT"));
