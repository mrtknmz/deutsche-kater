import { getMember } from "@/lib/auth/member";
import { readLessonNarration } from "@/lib/r19/narration-source";
import { r19TopicCode, contentHash } from "@/lib/r19/types";
import { readyLessonRecording } from "@/lib/audio/lesson-recording";
import { readyTimeline } from "@/lib/audio/ready-timeline";
import { ApiError, apiFailure } from "@/lib/validation/http";
import {
  isGuidedOfflineChunk,
  maxOfflineAudioBytes,
  offlineRecordingRange,
} from "@/lib/audio/offline-recording-range";
export const maxDuration = 60;
export async function GET(request: Request) {
  try {
    const { db } = await getMember();
    const params = new URL(request.url).searchParams;
    const code = r19TopicCode.parse(params.get("topic")),
      plan = contentHash.parse(params.get("plan")),
      asset = params.has("asset")
        ? contentHash.parse(params.get("asset"))
        : undefined;
    const { planId } = await readLessonNarration(db, code);
    const registration = readyTimeline(planId);
    if (
      planId !== plan ||
      (registration?.guideSha256 && asset !== registration.assetId) ||
      (asset && asset !== registration?.assetId)
    )
      throw new ApiError(
        409,
        "MATERIAL_CHANGED",
        "Dersin sesi güncellendi. Sayfayı yenileyebilirsin.",
      );
    const requestedRange = request.headers.get("range");
    const range =
      requestedRange && registration?.guideSha256
        ? offlineRecordingRange(requestedRange, registration.mp3Bytes)
        : null;
    if (requestedRange && !range)
      throw new ApiError(
        416,
        "INVALID_AUDIO_RANGE",
        "Bu ses parçası kaydedilemedi. Dersi yeniden açabilirsin.",
      );
    if (
      !range &&
      registration?.guideSha256 &&
      registration.mp3Bytes > 4_000_000
    )
      throw new ApiError(
        409,
        "AUDIO_CHUNK_REQUIRED",
        "Uzun kayıt için sayfayı yenileyerek yeniden deneyebilirsin.",
      );
    const ready = await readyLessonRecording(planId, request.signal);
    const timeline = ready && readyTimeline(planId, ready.assetId, ready.bytes);
    if (!ready || !timeline)
      throw new ApiError(
        404,
        "NO_READY_RECORDING",
        "Bu dersin hazır kaydı henüz yok.",
      );
    const audio = await fetch(ready.audioUrl, {
      cache: "no-store",
      redirect: "error",
      ...(range && { headers: { Range: range.header } }),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(30000)]),
    });
    if (range) {
      if (!isGuidedOfflineChunk(audio, range))
        throw new ApiError(
          503,
          "AUDIO_UNAVAILABLE",
          "Ses parçası doğrulanamadı.",
        );
      const bytes = await audio.arrayBuffer();
      if (bytes.byteLength !== range.size)
        throw new ApiError(
          503,
          "AUDIO_UNAVAILABLE",
          "Ses parçası eksik kaldı.",
        );
      return new Response(bytes, {
        status: 206,
        headers: {
          "content-type": "audio/mpeg",
          "content-length": String(range.size),
          "content-range": range.contentRange,
          "cache-control": "private, no-store",
          vary: "Cookie",
        },
      });
    }
    if (!audio.ok || audio.headers.get("content-type") !== "audio/mpeg")
      throw new ApiError(503, "AUDIO_UNAVAILABLE", "Ses kaydı indirilemedi.");
    const bytes = await audio.arrayBuffer();
    if (
      bytes.byteLength !== timeline.mp3Bytes ||
      bytes.byteLength > maxOfflineAudioBytes
    )
      throw new ApiError(503, "AUDIO_UNAVAILABLE", "Ses kaydı doğrulanamadı.");
    const { createHash } = await import("node:crypto");
    if (
      createHash("sha256").update(Buffer.from(bytes)).digest("hex") !==
      timeline.mp3Sha256
    )
      throw new ApiError(503, "AUDIO_UNAVAILABLE", "Ses kaydı doğrulanamadı.");
    return new Response(bytes, {
      headers: {
        "content-type": "audio/mpeg",
        "content-length": String(bytes.byteLength),
        "cache-control": "private, no-store",
        vary: "Cookie",
      },
    });
  } catch (e) {
    return apiFailure(e);
  }
}
