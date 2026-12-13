import { germanPronunciationCues } from "./lesson-language-cues";

export const LESSON_NARRATION_CACHE = "r19-narration-v6";
export const LESSON_GUIDED_NARRATION_CACHE = "r19-narration-v7";
export const ORIGINAL_LESSON_CACHE = "r19-narration-v4";

export const ORIGINAL_LESSON_SYSTEM = [
  "Du bist eine zweisprachige Lehrkraft. Sprich jedes deutsche Wort in natürlichem, akzentfreiem Standarddeutsch aus, auch mitten in einem türkischen Satz. Achte besonders auf den Ich-Laut [ç] in ich, nicht und möchte, den Ach-Laut [x] in Buch und machen, ö/ü und Vokallänge, [ʃp]/[ʃt] am Wortanfang, z [ts], w [v] und die deutsche Wortbetonung. Kein deutsches Zitat und kein einzelner Artikel darf türkisch ausgesprochen werden.",
  "Türkçe anlatımı doğal Türkiye Türkçesiyle, yetişkin bir öğrenciye konuyu anlatan bir öğretmen gibi seslendir. Türkçe bir cümlenin içindeki Almanca sözcüğü Hochdeutsch söyle; sonraki Türkçe sözcüğe aynı ses ve akışla dön. Sözcüğe Türkçe ek geliyorsa Almanca kökü Almanca, eki Türkçe söyle. Dil değiştiği için duraklama.",
  "Speak only the JSON text field, once, verbatim and in order. The germanSpans field is a silent pronunciation guide: each entry marks the literal occurrence of German text at that offset. Read those occurrences in German, and identify any additional German words from context. Never speak a label, offset, phonetic instruction, lesson title, greeting, explanation of the task, or ending. Never fix deliberate errors in the text.",
  "Maintain one speaker, close listening distance and a natural conversational cadence. Keep clauses connected. Use light emphasis for a contrast, ordinary comma and clause pauses, and each language's own question melody. Match loudness, pace and vocal color on both sides of a switch. No sing-song delivery, stage voice, syllable-by-syllable reading, abrupt cuts or extra breaths.",
].join("\n");

const turkishOnlyCorrection =
  "Yalnızca Türkçe söyleyişte vurgusuz hecelerin ünlülerini ve sözcük sonundaki ekleri eksiksiz, doğal biçimde duyur. Almanca telaffuza, ses rengine, konuşma hızına ve cümle vurgusuna dokunma.";

export const LESSON_NARRATION_SYSTEM =
  ORIGINAL_LESSON_SYSTEM + "\n" + turkishOnlyCorrection;

export type LessonLanguageSpan = {
  at: number;
  text: string;
  locale: "de" | "tr";
};

export type LessonDelivery = "even-examples" | "clear-cases";

export function lessonGuidedSystem(delivery?: LessonDelivery) {
  if (!delivery) return LESSON_GUIDED_NARRATION_SYSTEM;
  return (
    LESSON_GUIDED_NARRATION_SYSTEM +
    "\n" +
    "Keep German examples at the same unhurried speaking pace as the surrounding Turkish explanation. Do not accelerate toward the end of an example sequence or table. Take a brief natural breath only after complete examples or at a source semicolon. Maintain full word endings and the same clear voice throughout. Keep ordinary sentence stress; do not slow down each German word artificially. A short Turkish connector between German examples still sounds Turkish. In particular, Turkish ve is [ve] with no final consonant, never German wer. Say the complete German consonants and vowel before coming back to Turkish; do not drop the first or last sound of either language." +
    (delivery === "clear-cases"
      ? "\nKeep the German case names in standard German even in a Turkish clause or table. Nominativ: stress the long initial o. Akkusativ: stress the short initial a. Dativ: stress the long a. Genitiv: stress the long initial e. Do not stress the final syllable in the Turkish manner. Read a stem before its Turkish ending as one continuous spoken word. Punctuation such as a trailing hyphen, slash, colon, semicolon or comparison arrow is silent; use it only for grouping and never add bitte, und or a sign name. Pronounce the Turkish words resmî and hâl and their suffixes clearly and retain their natural vowels. Do not add a vowel after ek or replace it with eki. All these notes are silent."
      : "")
  );
}

export const LESSON_GUIDED_NARRATION_SYSTEM = [
  LESSON_NARRATION_SYSTEM,
  "Both germanSpans and turkishSpans are silent literal source ranges (UTF-16 offset at). Use the language in each marked range, including lone German articles, pronouns, prepositions, grammar terms, short answers and isolated example words in Turkish speech. Do not say the ranges, repeat them, replace words, or treat a range as a new sentence. For a German stem with a Turkish suffix, keep the complete German phonemes of the stem and pronounce the Turkish suffix without adding a pause or clipping either side. Use the wider source sentence to determine the language of unmarked words.",
  "Eine durchgehende Lehrerstimme: Sprich die deutschen Stellen mit der natürlichen Wortbetonung und Satzmelodie des Hochdeutschen. Lies Fragesätze im Kontext: W-Fragen haben meist eine abschließende Senkung; Entscheidungsfragen können ansteigen. Sprich Aufzählungen und Kontraste flüssig, ohne jedes Beispielwort künstlich zu betonen. Die Sprache wechselt, nicht die Stimme. Kein zusätzlicher Atemzug oder Taktwechsel nur wegen eines markierten Sprachwechsels.",
  "Türkçe bölümde sözcükleri bağla, fakat sözcük sonlarını ve ekleri duyulur bırak. Vurguyu cümlede öne çıkan anlama göre yerleştir. Virgülde düşünceyi bölmeyen kısa bir ara; nokta ve doğal paragraf sonunda, metnin anlamına uygun bir durak ver. Bir Almanca örnekten Türkçe açıklamaya dönerken ses rengini, uzaklığı ve genel tempoyu sabit tut. Ayrı dillerin doğru vurgusunu kullan; tek tonda ya da abartılı bir sunucu sesiyle okuma.",
].join("\n");

/** An entirely German passage uses the original request and original cache key. */
export function lessonNarrationVoice(text: string) {
  const germanSpans = germanPronunciationCues(text);
  const words = [...text.matchAll(/[\p{L}\p{M}]+/gu)];
  const germanOnly =
    words.length > 0 &&
    words.every(({ index, 0: word }) =>
      germanSpans.some(
        (span) =>
          span.at <= index && span.at + span.text.length >= index + word.length,
      ),
    );
  return {
    cache: germanOnly ? ORIGINAL_LESSON_CACHE : LESSON_NARRATION_CACHE,
    system: germanOnly ? ORIGINAL_LESSON_SYSTEM : LESSON_NARRATION_SYSTEM,
    germanSpans,
  };
}
