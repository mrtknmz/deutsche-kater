import "server-only";
import { createHash } from "node:crypto";
import rows from "@/content/r19/lesson-language-guide.json";
import compatibility from "@/content/r19/cutover-compatibility.json";
import type { LessonLanguageSpan } from "@/lib/ai/lesson-narration-voice";

const guideByTopic: Readonly<Record<string, readonly (readonly unknown[])[]>> =
  rows;
const formerGuides: Readonly<
  Record<string, Readonly<Record<string, readonly unknown[]>>>
> = compatibility.languageGuides;

/** Interpret offsets only for the exact current text they were built from. */
export function narrationLanguageGuide(
  topic: string,
  index: number,
  text: string,
): LessonLanguageSpan[] | undefined {
  const current = Object.hasOwn(guideByTopic, topic)
    ? guideByTopic[topic]?.[index]
    : undefined;
  const textHash = createHash("sha256").update(text).digest("hex");
  const entry =
    current?.[0] === textHash
      ? current
      : Object.hasOwn(formerGuides, topic)
        ? formerGuides[topic]?.[index]
        : undefined;
  if (!entry || entry[0] !== textHash || (entry.length - 1) % 3 !== 0)
    return undefined;
  const spans: LessonLanguageSpan[] = [];
  let end = 0;
  for (let i = 1; i < entry.length; i += 3) {
    const at = entry[i],
      length = entry[i + 1],
      language = entry[i + 2];
    if (
      typeof at !== "number" ||
      typeof length !== "number" ||
      !Number.isSafeInteger(at) ||
      !Number.isSafeInteger(length) ||
      at < end ||
      length < 1 ||
      at + length > text.length ||
      (language !== 0 && language !== 1)
    )
      throw new Error("Invalid narration language guide");
    end = at + length;
    spans.push({
      at,
      text: text.slice(at, end),
      locale: language === 1 ? "de" : "tr",
    });
  }
  return spans.length ? spans : undefined;
}
