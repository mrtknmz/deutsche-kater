import "server-only";
import recordings from "@/content/r19/audio-timelines.json";
import compatibility from "@/content/r19/cutover-compatibility.json";
import { audioCue } from "./lesson-timeline";
type RecordingProof = (typeof recordings)[number] & { guideSha256?: string };
// Keep exact recordings available to both catalogue versions during the cutover.
// The caller always derives planId from the database's current lesson.
const available: RecordingProof[] = [
  ...recordings,
  ...compatibility.recordings,
];
const released = new Map<string, RecordingProof>(
  available.map((row) => [row.planId, row]),
);
if (released.size !== available.length)
  throw new Error("Duplicate lesson recording plan");
export function readyTimeline(
  planId: string,
  assetId?: string,
  bytes?: number,
) {
  const proof = released.get(planId);
  return proof &&
    (assetId === undefined || proof.assetId === assetId) &&
    (bytes === undefined || proof.mp3Bytes === bytes)
    ? { ...proof, cues: proof.cues.map((c) => audioCue.parse(c)) }
    : null;
}
