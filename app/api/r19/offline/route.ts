import { getMember } from "@/lib/auth/member";
import { readR19ReaderCatalog } from "@/lib/r19/source";
import { readLessonNarration } from "@/lib/r19/narration-source";
import { studyScopeForUser } from "@/lib/r19/local-scope";
import { readyTimeline } from "@/lib/audio/ready-timeline";
import { r19TopicCode } from "@/lib/r19/types";
import { apiFailure, apiJson } from "@/lib/validation/http";
export async function GET(request: Request) {
  try {
    const { db, userId } = await getMember();
    const code = r19TopicCode.parse(
      new URL(request.url).searchParams.get("topic"),
    );
    const [{ topic, planId }, catalog] = await Promise.all([
      readLessonNarration(db, code),
      readR19ReaderCatalog(db),
    ]);
    const timeline = readyTimeline(planId);
    return apiJson({
      scope: studyScopeForUser(userId),
      editionId: topic.edition_id,
      topic,
      planId,
      catalog,
      cues: timeline?.cues ?? [],
      audioReady: !!timeline,
      recordingId: timeline?.guideSha256 ? timeline.assetId : undefined,
      audioBytes: timeline?.guideSha256 ? timeline.mp3Bytes : undefined,
      audioSha256: timeline?.guideSha256 ? timeline.mp3Sha256 : undefined,
      savedAt: new Date().toISOString(),
    });
  } catch (e) {
    return apiFailure(e);
  }
}
