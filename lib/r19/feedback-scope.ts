import { foldedSearch } from "./text";

export const whilePluralExercise = "R19-O-191__OPEN_V1";

export const whilePluralTeachingNote =
  "Keep the following two cases distinct and name the relevant form each time. In während langer Gespräche there is no article, but there IS an inflected adjective: the -er in langer shows the genitive plural. In während Gesprächen there is neither an article nor an inflected adjective to show the genitive, and Gesprächen is dative plural in this construction. Compare the learner's actual statements to these two facts. In Turkish, for the group with langer, never write ‘artikel veya sıfat eki bulunmadığı’ or any wording that says the adjective ending is absent. The article is absent; the adjective and its ending are present. When the learner got both facts right, explain the difference directly in two or three ordinary sentences and leave extra praise out.";

const example = /\bwahrend (langer gesprache|gesprachen)\b/gu;
const noEnding =
  /\bsifat(?:\s+(?:cekimi|eki|sonu|bitimi))?\s+(?:da\s+)?(?:yok\w*|bulunma\w*|olmad\w*|(?:yer\s+)?almad\w*)\b/u;
const falseDative =
  /\bdativ\s+(?:cogulu?\s+)?(?:gosterir|kullanilir|halindedir|bicimindedir)\b/u;

/** Reject an explicit contradiction about the adjective-marked example. */
export function contradictsWhilePlural(text: string): boolean {
  const normalized = foldedSearch(text.replace(/[*_`]/gu, "")).replace(
    /\s+/gu,
    " ",
  );
  const examples = [...normalized.matchAll(example)];
  return examples.some((match, i) => {
    if (match[1] !== "langer gesprache") return false;
    const start = match.index + match[0].length;
    const after =
      normalized.slice(start, examples[i + 1]?.index).split(/[.!?;]/u, 1)[0] ??
      "";
    return noEnding.test(after) || falseDative.test(after);
  });
}
