import { createHash } from "node:crypto";
import { GEMINI_LIVE, GEMINI_READER_VOICE } from "@/lib/ai/gemini-live";
import {
  LESSON_NARRATION_CACHE,
  LESSON_NARRATION_SYSTEM,
  LESSON_GUIDED_NARRATION_CACHE,
  LESSON_GUIDED_NARRATION_SYSTEM,
} from "@/lib/ai/lesson-narration-voice";

export function lessonRecordingKey(planId: string, guideSha256?: string) {
  if (!/^[0-9a-f]{64}$/.test(planId)) throw new Error("Invalid lesson plan");
  if (guideSha256 !== undefined && !/^[0-9a-f]{64}$/.test(guideSha256))
    throw new Error("Invalid lesson recording guide");
  const assetId = createHash("sha256")
    .update(
      JSON.stringify(
        guideSha256
          ? [
              "r19-lesson-mp3-v2",
              planId,
              GEMINI_LIVE,
              GEMINI_READER_VOICE,
              LESSON_GUIDED_NARRATION_CACHE,
              LESSON_GUIDED_NARRATION_SYSTEM,
              guideSha256,
            ]
          : [
              "r19-lesson-mp3-v1",
              planId,
              GEMINI_LIVE,
              GEMINI_READER_VOICE,
              LESSON_NARRATION_CACHE,
              LESSON_NARRATION_SYSTEM,
            ],
      ),
    )
    .digest("hex");
  return { assetId, path: `tts/r19-lesson-mp3-v1/${assetId}.mp3` };
}
