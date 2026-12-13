#!/usr/bin/env node
/**
 * Upload a generated Piper manifest to the private Supabase audio bucket.
 * Run only from a protected operator shell; the service key is read from the
 * environment and is never printed or written to the manifest.
 */
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";

const manifestPath = process.argv[2] && resolve(process.argv[2]);
if (!manifestPath)
  throw new Error(
    "usage: node tools/piper_audio_upload.mjs /path/to/manifest.json",
  );
const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const bucket = process.env.AUDIO_STORAGE_BUCKET?.trim() || "audio-private";
if (!url || !serviceKey)
  throw new Error(
    "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required",
  );

const records = JSON.parse(await readFile(manifestPath, "utf8"));
if (!Array.isArray(records) || records.length === 0)
  throw new Error("manifest must be a non-empty array");
const supabase = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

for (const record of records) {
  if (
    typeof record.storage_path !== "string" ||
    isAbsolute(record.storage_path)
  )
    throw new Error("manifest contains an invalid storage path");
  const root = dirname(manifestPath);
  const filePath = resolve(root, record.storage_path);
  if (relative(root, filePath).startsWith(".."))
    throw new Error("manifest path escapes its output directory");
  const bytes = await readFile(filePath);
  if (bytes.byteLength !== Number(record.byte_length))
    throw new Error(`byte length mismatch for ${record.asset_id}`);
  const uploaded = await supabase.storage
    .from(bucket)
    .upload(record.storage_path, bytes, {
      contentType: "audio/wav",
      cacheControl: "31536000",
      upsert: true,
    });
  if (uploaded.error) throw new Error(`upload failed for ${record.asset_id}`);
  const { error } = await supabase.from("audio_assets").upsert(
    {
      asset_id: record.asset_id,
      source_key: record.source_key,
      kind: record.kind,
      provider: "piper-local",
      locale: record.locale,
      voice: record.voice,
      output_format: "audio/wav",
      content_hash: record.asset_id,
      storage_bucket: bucket,
      storage_path: record.storage_path,
      mime_type: "audio/wav",
      byte_length: record.byte_length,
    },
    { onConflict: "asset_id" },
  );
  if (error) throw new Error(`metadata failed for ${record.asset_id}`);
}
console.log(`uploaded=${records.length} bucket=${bucket}`);
