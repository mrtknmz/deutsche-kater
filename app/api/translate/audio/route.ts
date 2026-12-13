import { requirePremium } from "@/lib/billing/access";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { rateLimit } from "@/lib/db/actions";
import { GeminiLiveError, pronounceWithGeminiLive } from "@/lib/ai/gemini-live";
import {
  translationAudioLimit,
  translationAudioMaxBytes,
} from "@/lib/translation-audio";
import {
  ApiError,
  apiFailure,
  parseBody,
  verifyOrigin,
} from "@/lib/validation/http";
import { patientIdentifierSignals } from "@/lib/validation/privacy";

export const runtime = "nodejs";
export const maxDuration = 150;

const input = z
  .object({
    text: z
      .string()
      .trim()
      .min(1)
      .max(translationAudioLimit)
      .regex(/[\p{L}\p{N}]/u),
    language: z.enum(["tr", "de"]),
  })
  .strict();

export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const member = await getMember();
    await requirePremium(member);
    const { db } = member;
    const { text, language } = await parseBody(request, input);
    if (patientIdentifierSignals(text).length)
      throw new ApiError(
        400,
        "PATIENT_IDENTIFIER",
        "Kişisel hasta bilgisi yerine anonim bir metin kullanabilirsin.",
      );
    await rateLimit("tutor", db);
    let wav: Buffer;
    try {
      wav = await pronounceWithGeminiLive(
        text,
        language === "de" ? "de-DE" : "tr-TR",
        request.signal,
      );
    } catch (error) {
      const code =
        error instanceof GeminiLiveError ? error.code : "AUDIO_REQUEST_FAILED";
      if (!request.signal.aborted)
        console.error("translation_audio_failed", { code });
      if (code === "LIVE_AUDIO_MISMATCH")
        throw new ApiError(
          422,
          "AUDIO_TEXT_MISMATCH",
          "Metin sesle eşleşmedi. Daha kısa bir parça deneyebilirsin.",
        );
      throw new ApiError(
        503,
        "TTS_UNAVAILABLE",
        "Ses hazırlanamadı. Tekrar deneyebilirsin.",
      );
    }
    if (wav.length > translationAudioMaxBytes)
      throw new ApiError(
        422,
        "AUDIO_TOO_LONG",
        "Bu metin ses için uzun. Daha kısa bir parça deneyebilirsin.",
      );
    return new Response(Uint8Array.from(wav), {
      headers: {
        "Content-Type": "audio/wav",
        "Cache-Control": "private, no-store",
        Vary: "Cookie",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return apiFailure(error);
  }
}
