import "server-only";
import { createHmac } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError } from "@/lib/validation/http";
import { lessonRecordingKey } from "./lesson-recording-key";
import { readyTimeline } from "./ready-timeline";
import { lessonR2Origin } from "./r2-config";

const expiresIn = 3600;
const mimeType = "audio/mpeg";

function r2PlaybackUrl(assetId: string) {
  const origin = lessonR2Origin();
  const key = process.env.DK_RECORDING_SIGNING_KEY;
  if (!origin || !key) return null;
  const expires = Math.floor(Date.now() / 1000) + expiresIn;
  const signature = createHmac("sha256", Buffer.from(key, "hex"))
    .update(`dk-lesson-v1\n${assetId}\n${expires}`)
    .digest("hex");
  const url = new URL(`/r19/${assetId}.mp3`, origin);
  url.searchParams.set("expires", String(expires));
  url.searchParams.set("sig", signature);
  return url;
}

/** Only the released recording for the current source and voice can be served. */
export async function readyLessonRecording(
  planId: string,
  signal?: AbortSignal,
) {
  const registration = readyTimeline(planId);
  if (!registration) return null;
  const { assetId, path } = lessonRecordingKey(
    planId,
    registration.guideSha256,
  );
  if (registration.assetId !== assetId)
    throw new Error("Invalid released lesson recording");
  const url = r2PlaybackUrl(assetId);
  if (url) {
    try {
      const deadline = AbortSignal.timeout(5000);
      const head = await fetch(url, {
        method: "HEAD",
        redirect: "error",
        cache: "no-store",
        signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      });
      if (
        head.ok &&
        head.headers.get("content-type") === mimeType &&
        Number(head.headers.get("x-recording-bytes")) === registration.mp3Bytes
      )
        return {
          audioUrl: url.href,
          expiresIn,
          mimeType,
          assetId,
          bytes: registration.mp3Bytes,
        };
      if (head.status !== 404)
        console.error("r19_lesson_r2_lookup", { status: head.status });
    } catch {
      signal?.throwIfAborted();
      console.error("r19_lesson_r2_lookup_failed");
    }
  }
  if (registration.guideSha256)
    throw new ApiError(
      503,
      "AUDIO_STORAGE_UNAVAILABLE",
      "Dersin kaydı şu anda açılamıyor. Yeniden deneyebilirsin.",
    );
  const storage = createAdminClient().storage.from(
    process.env.AUDIO_STORAGE_BUCKET?.trim() || "audio-private",
  );
  const found = await storage.exists(path);
  if (!found.data) return null;
  const signed = await storage.createSignedUrl(path, expiresIn);
  if (!signed.data?.signedUrl)
    throw new ApiError(
      503,
      "AUDIO_STORAGE_UNAVAILABLE",
      "Dersin sesi şu anda yüklenemedi.",
    );
  return {
    audioUrl: signed.data.signedUrl,
    expiresIn,
    mimeType,
    assetId,
    bytes: undefined,
  };
}
