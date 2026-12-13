import { expect, it } from "vitest";
import { germanPronunciationCues } from "@/lib/ai/lesson-language-cues";
import {
  lessonNarrationVoice,
  ORIGINAL_LESSON_SYSTEM,
} from "@/lib/ai/lesson-narration-voice";

it("guides a German phrase and stem without labeling their Turkish gloss or suffix German", () => {
  const text =
    "Heute beginnt der Kurs. — Kurs bugün başlıyor. Sprechen’deki ilk ses Almanca, çeviri ise Türkçe.";
  const cues = germanPronunciationCues(text);
  expect(cues).toEqual([
    { at: 0, text: "Heute beginnt der Kurs" },
    { at: text.indexOf("Sprechen"), text: "Sprechen" },
  ]);
});

it("reuses the original German request and applies only the Turkish instruction to mixed speech", () => {
  const german = "Heute beginnt der Kurs um neun.";
  expect(lessonNarrationVoice(german)).toEqual({
    cache: "r19-narration-v4",
    system: ORIGINAL_LESSON_SYSTEM,
    germanSpans: [{ at: 0, text: "Heute beginnt der Kurs um neun" }],
  });
  const mixed = german + " Kurs bugün saat dokuzda başlıyor.";
  const voice = lessonNarrationVoice(mixed);
  expect(voice.cache).toBe("r19-narration-v6");
  expect(voice.germanSpans).toEqual(lessonNarrationVoice(german).germanSpans);
  expect(voice.system.slice(0, ORIGINAL_LESSON_SYSTEM.length)).toBe(
    ORIGINAL_LESSON_SYSTEM,
  );
  expect(voice.system.slice(ORIGINAL_LESSON_SYSTEM.length)).toMatch(
    /^\nYalnızca Türkçe/u,
  );
});
