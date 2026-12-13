// High confidence cues for the speaker. Unmarked words still keep their own
// language; the guide is never part of the spoken text.
const german = new Set(
  `ich du sie wir ihr mich dich sich mir dir euch uns ihnen der die das den dem des ein eine einer eines einem einen mein meine meinen dein deine kein keine keinem keinen
    sein sind seid bist bin ist war waren gewesen habe hast hat haben habt hatte hatten wird wirst werden werdet wurde wurden würde würdest würden
    nicht nichts noch schon weil dass obwohl damit sobald solange wenn sofern während bevor nachdem falls seitdem indem sodass entweder sondern trotzdem deshalb deswegen daher jedoch dennoch und oder aber zum zur vom beim im ins ans aufs
    bitte danke heute gestern morgen jetzt gleich später früh früher immer oft manchmal selten nie wo wohin woher wann warum wieso welcher welche welches wie wen wem wer was hier dort dorthin davon dafür darüber daran darauf darunter damit darin dabei womit wovon woran worauf worüber
    deutsch deutsche deutschen deutschland spreche sprechen sprichst spricht sprich sprecht sprach gesprochen möchte möchten möchtest möchtet übe üben schön buch bücher zeit heißt heißen wissen weiß wirklich richtig falsch sehen siehst sieh essen isst iss fahren fährst fahr mach mache machen macht machst arbeiten lerne lernen liest lesen gehen gehst geht gegangen beginnt beginnen begonnen aufstehen stehe stehen stelle stellen sitze sitzen setze setzen liegen legen hängt hängen hing hängte schreiben schrieb geschrieben trinken trinke trinkt frühstück frühstücken tee unterricht hausaufgaben nachmittag wort wörterbuch schreibtisch wohnung fenster straße wasser zwei zwölf sieben sechs fünf eins vier drei acht neun zehn
    pronomen imperativ imperativsätze akkusativ dativ nominativ genitiv präsens präteritum perfekt plusquamperfekt konjunktiv nebensatz hauptsatz verben verb wortstellung satzbau trennbar untrennbar`.split(
    /\s+/u,
  ),
);
const turkish = new Set(
  `bu bir ile ve de da ya ne mi mu ama fakat ancak veya yani için gibi çok kadar sonra önce denir olur gelir olan olarak biçiminde fiil fiili fiilin özne özneyi öznenin cümle örnek örnekte sözcük kelime zaman yer ikinci ilk sonunda başında onun sen ben biz siz onlar içinde göre üzere burada buradaki anlam ifade ise eder var yok değil olmak hangi kullanılır kalır bak demek daha aynı her en tek son biri birlikte tam bugün sabah ders konu ancak daima sonra`.split(
    /\s+/u,
  ),
);
const contextOnly = new Set(["an", "in", "am", "er", "es", "kurs", "hat"]);
const wordShape = /\b(?:[A-Z]\d+)\b|[\p{L}\p{M}]+/gu;
const markedGerman = (word: string) =>
  german.has(word) ||
  /[äß]|(?:sch|tsch)|(?:lichkeit|keit|schaft|ieren|chen|zeitig)$/u.test(word);
const markedTurkish = (word: string) =>
  turkish.has(word) || /[ğışç\u0307]/u.test(word);

/** Literal source offsets let a German stem keep its sound before a Turkish suffix. */
export function germanPronunciationCues(text: string) {
  const cues: { at: number; text: string }[] = [];
  // Paired translations, quotes and table cells form their own phrase. Keep
  // ordinary German function words with the surrounding clause when confident.
  for (const phrase of text.matchAll(/[^.!?;:()\[\]“”"«»—\n]+/gu)) {
    const tokens = [...phrase[0].matchAll(wordShape)];
    const first = tokens.at(0);
    const last = tokens.at(-1);
    if (!first || !last) continue;
    const words = tokens.map((token) => token[0].toLocaleLowerCase("de-DE"));
    const hasTurkish = words.some(markedTurkish);
    const confident = words.filter(markedGerman).length;
    if (
      !hasTurkish &&
      confident >= 2 &&
      confident * 2 >= words.length &&
      !/['’]/u.test(phrase[0])
    ) {
      cues.push({
        at: phrase.index + first.index,
        text: phrase[0].slice(first.index, last.index + last[0].length),
      });
      continue;
    }
    for (const token of tokens) {
      const word = token[0].toLocaleLowerCase("de-DE");
      // In Turkish, "da" and "de" are frequently standalone particles.
      if (!markedTurkish(word) && !contextOnly.has(word) && markedGerman(word))
        cues.push({ at: phrase.index + token.index, text: token[0] });
    }
  }
  return cues.slice(0, 64);
}
