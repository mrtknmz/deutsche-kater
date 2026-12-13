import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import timelines from "@/content/r19/audio-timelines.json";
import corpus from "@/content/r19/corpus.json";
import { cueAt, lessonCues } from "@/lib/audio/lesson-timeline";
import { lessonRecordingKey } from "@/lib/audio/lesson-recording-key";
import { readyTimeline } from "@/lib/audio/ready-timeline";
import { buildNarration, narrationRecipe } from "@/lib/r19/narration";
describe("audio sections are measured source-bound groups", () => {
  it("uses actual PCM byte durations and the same .19 second join gap", () => {
    const cues = lessonCues(
      [
        { label: "A", anchors: ["first"] },
        { label: "B", anchors: ["second"] },
      ],
      [48000, 96000],
    );
    expect(cues.map((c) => [c.start, c.end])).toEqual([
      [0, 1],
      [1.19, 3.19],
    ]);
    expect(cueAt(cues, 1.1)).toBe(0);
    expect(cueAt(cues, 1.2)).toBe(1);
    expect(cueAt(cues, 1.18999999)).toBe(1);
    expect(() => lessonCues([{ label: "A", anchors: [] }], [])).toThrow();
  });
  it("accepts every verified recording only with its exact current source/asset/byte count", () => {
    expect(timelines.length).toBeGreaterThan(0);
    expect(new Set(timelines.map((row) => row.topicCode)).size).toBe(
      timelines.length,
    );
    for (const row of timelines) {
      const topic = corpus.topics.find((t) => t.code === row.topicCode);
      if (!topic) throw new Error("Recording has no current source topic");
      const parts = buildNarration({
        ...topic,
        diagrams: corpus.diagrams.filter((d) => d.topic_id === topic.id),
      } as Parameters<typeof buildNarration>[0]);
      const planId = createHash("sha256")
        .update(
          JSON.stringify([narrationRecipe, topic.id, topic.body_sha256, parts]),
        )
        .digest("hex");
      expect(row.planId).toBe(planId);
      expect(row.cues).toHaveLength(parts.length);
      const guide = "guideSha256" in row ? row.guideSha256 : undefined;
      expect(row.assetId).toBe(lessonRecordingKey(planId, guide).assetId);
      expect(
        readyTimeline(row.planId, row.assetId, row.mp3Bytes)?.cues,
      ).toHaveLength(row.cues.length);
      expect(
        readyTimeline(row.planId, row.assetId, row.mp3Bytes + 1),
      ).toBeNull();
      expect(readyTimeline("a".repeat(64), row.assetId)).toBeNull();
      for (const [i, cue] of row.cues.entries()) {
        expect(cue.end).toBeGreaterThan(cue.start);
        expect(cue.anchors.length).toBeGreaterThan(0);
        if (i) expect(cue.start - row.cues[i - 1]!.end).toBeCloseTo(0.19, 6);
      }
    }
  });
});
