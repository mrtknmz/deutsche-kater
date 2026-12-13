import { readyTimeline } from "@/lib/audio/ready-timeline";
import { readyLessonRecording } from "@/lib/audio/lesson-recording";
import { getMember } from "@/lib/auth/member";
import { issueAudioPlayback } from "@/lib/audio/storage";
import { rateLimit } from "@/lib/db/actions";
import {
  lessonNarrationRequest,
  narrationMaterial,
} from "@/lib/r19/narration-source";
import {
  apiFailure,
  apiJson,
  ApiError,
  parseBody,
  verifyOrigin,
} from "@/lib/validation/http";

export const runtime = "nodejs";
export const maxDuration = 150;

export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const { db } = await getMember();
    const input = await parseBody(request, lessonNarrationRequest);
    const material = await narrationMaterial(db, input);
    if (material.partCount !== undefined) {
      const ready = await readyLessonRecording(material.planId, request.signal);
      const timeline = ready
        ? readyTimeline(material.planId, ready.assetId, ready.bytes)
        : null;
      return apiJson(
        ready
          ? { ...ready, cues: timeline?.cues ?? [] }
          : { partCount: material.partCount, sections: material.sections },
      );
    }
    if (readyTimeline(input.planId)?.guideSha256)
      throw new ApiError(
        409,
        "NARRATION_RECORDING_CHANGED",
        "Dersin hazır kaydı güncellendi. Dersi yenileyerek dinleyebilirsin.",
      );
    return apiJson(
      await issueAudioPlayback(material, request.signal, () =>
        rateLimit("tutor", db),
      ),
    );
  } catch (error) {
    return apiFailure(error);
  }
}
