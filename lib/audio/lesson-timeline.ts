import { z } from "zod";
export const audioSection = z.object({
  label: z.string(),
  anchors: z.array(z.string()),
});
export const audioCue = audioSection
  .extend({
    index: z.number().int().nonnegative(),
    start: z.number().nonnegative(),
    end: z.number().positive(),
  })
  .refine((c) => c.end > c.start);
export type AudioCue = z.infer<typeof audioCue>;
export type AudioSection = z.infer<typeof audioSection>;
export function lessonCues(
  sections: AudioSection[],
  sizes: number[],
): AudioCue[] {
  let cursor = 0;
  return sections.map((section, index) => {
    const seconds = (sizes[index] ?? 0) / 48000;
    if (!(seconds > 0)) throw Error("Dersin bölüm süresi bulunamadı.");
    const cue = { ...section, index, start: cursor, end: cursor + seconds };
    cursor += seconds + 0.19;
    return cue;
  });
}
export function cueAt(cues: AudioCue[], time: number) {
  for (let index = cues.length - 1; index >= 0; index--)
    if (time + 0.001 >= cues[index]!.start) return index;
  return 0;
}
