import "server-only";
import { getMember } from "@/lib/auth/member";
import { enforced, requirePremium } from "@/lib/billing/access";
import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError } from "@/lib/validation/http";
import {
  LESSON_GUIDED_NARRATION_CACHE,
  LESSON_GUIDED_NARRATION_SYSTEM,
  lessonNarrationVoice,
  type LessonLanguageSpan,
} from "@/lib/ai/lesson-narration-voice";
import {
  GEMINI_AUDIO_FORMAT,
  GEMINI_LIVE,
  GEMINI_PROVIDER,
  GEMINI_READER_VOICE,
  GeminiLiveError,
  narrateWithGeminiLive,
  readWithGeminiLive,
} from "@/lib/ai/gemini-live";

const mimeType = "audio/wav";
const expiresIn = 600;
type AudioMaterial = {
  sourceKey: string;
  text: string;
  locale: "de-DE" | "tr-TR";
  kind: "tts";
  narration?: true;
  languageGuide?: readonly LessonLanguageSpan[];
};

function storageUnavailable() {
  return new ApiError(
    503,
    "AUDIO_STORAGE_UNAVAILABLE",
    "Ses şu anda yüklenemedi. Biraz sonra yeniden deneyebilirsin.",
  );
}

/** Cache only a complete reading whose Live transcript agrees with the selected R19 words. */
export async function issueAudioPlayback(
  material: AudioMaterial,
  signal?: AbortSignal,
  onSynthesis?: () => Promise<void>,
) {
  if (
    !/^r19_[a-f0-9-]{36}_[a-f0-9]{24}$/.test(material.sourceKey) ||
    !material.text.trim() ||
    material.text.length > 1200
  )
    throw new ApiError(400, "INVALID_INPUT", "Ses kaynağı doğrulanamadı.");
  const lessonVoice = !material.narration
    ? null
    : material.languageGuide
      ? {
          cache: LESSON_GUIDED_NARRATION_CACHE,
          system: LESSON_GUIDED_NARRATION_SYSTEM,
        }
      : lessonNarrationVoice(material.text);
  const assetId = createHash("sha256")
    .update(
      JSON.stringify({
        contract: lessonVoice?.cache ?? "r19-verified-word-reading-v1",
        ...(lessonVoice ? { systemInstruction: lessonVoice.system } : {}),
        model: GEMINI_LIVE,
        voice: GEMINI_READER_VOICE,
        format: GEMINI_AUDIO_FORMAT,
        ...material,
      }),
    )
    .digest("hex");
  const path = `tts/${lessonVoice?.cache ?? "r19-live-v1"}/${assetId}.wav`;
  const admin = createAdminClient();
  const bucket = process.env.AUDIO_STORAGE_BUCKET?.trim() || "audio-private";
  const storage = admin.storage.from(bucket);
  const known = await admin
    .from("audio_assets")
    .select("storage_path,mime_type,storage_bucket")
    .eq("asset_id", assetId)
    .eq("provider", GEMINI_PROVIDER)
    .maybeSingle();
  if (known.error) throw storageUnavailable();
  if (
    known.data &&
    (known.data.storage_path !== path ||
      known.data.mime_type !== mimeType ||
      known.data.storage_bucket !== bucket)
  )
    throw storageUnavailable();
  if (known.data) {
    const cached = await storage.createSignedUrl(path, expiresIn);
    if (cached.data?.signedUrl)
      return { audioUrl: cached.data.signedUrl, expiresIn, mimeType, assetId };
  }
  // Recover an object left by a successful synthesis with an interrupted metadata write.
  const cached = await storage.download(path);
  let byteLength = cached.data?.size ?? 0;
  if (!byteLength) {
    // Existing recordings remain free, including offline lesson playback.
    if (enforced()) await requirePremium(await getMember());
    await onSynthesis?.();
    let bytes: Buffer;
    try {
      bytes = material.narration
        ? await narrateWithGeminiLive(
            material.text,
            signal,
            material.languageGuide,
          )
        : await readWithGeminiLive(material.text, material.locale, signal);
    } catch (error) {
      const code =
        error instanceof GeminiLiveError ? error.code : "AUDIO_REQUEST_FAILED";
      if (!signal?.aborted) console.error("r19_live_audio_failed", { code });
      if (code === "LIVE_AUDIO_MISMATCH")
        throw new ApiError(
          422,
          "AUDIO_TEXT_MISMATCH",
          material.narration
            ? "Ders kaydı metinle eşleşmedi. Yeniden deneyebilirsin."
            : "Ses kitaptaki seçimle örtüşmedi. Daha kısa bir cümleyle yeniden deneyebilirsin.",
        );
      throw new ApiError(
        503,
        "TTS_UNAVAILABLE",
        "Ses şu anda hazırlanamadı. Biraz sonra yeniden deneyebilirsin.",
      );
    }
    signal?.throwIfAborted();
    const uploaded = await storage.upload(path, bytes, {
      contentType: mimeType,
      cacheControl: "3600",
      upsert: !material.narration,
    });
    if (uploaded.error && material.narration) {
      const winner = await storage.download(path);
      if (!winner.data?.size) throw storageUnavailable();
      byteLength = winner.data.size;
    } else {
      if (uploaded.error) throw storageUnavailable();
      byteLength = bytes.length;
    }
  }
  const recorded = await admin.from("audio_assets").upsert(
    {
      asset_id: assetId,
      simulation_task_id: null,
      source_key: material.sourceKey,
      kind: "tts",
      provider: GEMINI_PROVIDER,
      locale: material.locale,
      voice: GEMINI_READER_VOICE,
      output_format: GEMINI_AUDIO_FORMAT,
      content_hash: assetId,
      storage_bucket: bucket,
      storage_path: path,
      mime_type: mimeType,
      byte_length: byteLength,
    },
    { onConflict: "asset_id" },
  );
  if (recorded.error) throw storageUnavailable();
  const playback = await storage.createSignedUrl(path, expiresIn);
  if (!playback.data?.signedUrl) throw storageUnavailable();
  return { audioUrl: playback.data.signedUrl, expiresIn, mimeType, assetId };
}
