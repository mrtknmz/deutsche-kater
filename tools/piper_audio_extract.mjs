#!/usr/bin/env node
/**
 * Export only the server-side Hören transcripts needed by the protected Piper
 * generator. The output must live outside the repository and is mode 0600.
 * The service key is read from the environment and never printed.
 */
import { chmod, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";

const outputPath = process.argv[2] && resolve(process.argv[2]);
if (!outputPath)
  throw new Error(
    "usage: node tools/piper_audio_extract.mjs /protected/hoeren-secrets.json",
  );
const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
if (!url || !serviceKey)
  throw new Error(
    "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required",
  );

const supabase = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const section = await supabase
  .from("assessment_sections")
  .select("id")
  .eq("code", "HOEREN")
  .single();
if (section.error || !section.data?.id)
  throw new Error("Hören section lookup failed");

const tasks = await supabase
  .from("simulation_tasks")
  .select("id,task_code")
  .eq("assessment_section_id", section.data.id)
  .order("task_code");
if (tasks.error || !tasks.data?.length)
  throw new Error("Hören task lookup failed");

const secrets = await supabase
  .from("simulation_task_secrets")
  .select("simulation_task_id,secret_payload")
  .in(
    "simulation_task_id",
    tasks.data.map((task) => task.id),
  );
if (secrets.error || secrets.data?.length !== tasks.data.length)
  throw new Error("Hören transcript lookup was incomplete");

const byTask = new Map(
  secrets.data.map((row) => [row.simulation_task_id, row.secret_payload]),
);
const items = tasks.data.map((task) => {
  const payload = byTask.get(task.id);
  const transcript =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? payload.transcript
      : null;
  if (typeof transcript !== "string" || !transcript.trim())
    throw new Error(`Hören transcript missing for ${task.task_code}`);
  return {
    source_key: task.task_code,
    text: transcript,
    locale: "de-DE",
    kind: "simulation",
  };
});

await writeFile(outputPath, JSON.stringify(items, null, 2) + "\n", {
  encoding: "utf8",
  mode: 0o600,
});
await chmod(outputPath, 0o600);
console.log(`extracted=${items.length} output=${outputPath}`);
