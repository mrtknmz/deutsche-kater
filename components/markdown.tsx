import ReactMarkdown from "react-markdown";
import type { Json } from "@/lib/db/types";
import { InlinePronunciation } from "./inline-pronunciation";

const pronunciationTokens: Record<string, readonly string[]> = {
  "A1-AUS-001": ["E", "I", "B", "P", "D", "T"],
  "A1-AUS-002": [
    "Mädchen",
    "Äpfel",
    "schön",
    "zwölf",
    "Tür",
    "fünf",
    "spät",
    "Käse",
    "hören",
  ],
  "A1-AUS-003": [
    "bieten",
    "bitten",
    "Ofen",
    "offen",
    "fühlen",
    "füllen",
  ],
  "A1-AUS-004": [
    "ich",
    "nicht",
    "Milch",
    "Bücher",
    "Küche",
    "Buch",
    "auch",
    "machen",
    "Loch",
  ],
  "A1-AUS-005": [
    "Schule",
    "spielen",
    "Stadt",
    "Zeit",
    "Sonne",
    "Straße",
    "sagen",
    "sprechen",
    "stehen",
  ],
  "A1-AUS-006": [
    "Tag",
    "Tage",
    "Hund",
    "Hunde",
    "Dieb",
    "Diebe",
    "Weg",
    "Berg",
    "Bad",
  ],
  "A1-AUS-007": [
    "Arbeit",
    "Mutter",
    "Krankenhaus",
    "aufstehen",
    "anrufen",
    "ARbeit",
    "MUTter",
    "KRANkenhaus",
    "AUFstehen",
    "ANrufen",
  ],
  "FSP-AUS-001": [
    "Metoprolol",
    "Bisoprolol",
    "fünfzig",
    "fünf",
    "Milligramm",
    "täglich",
    "Gastroenterologie",
    "Gas-tro-en-te-ro-lo-gie",
  ],
  "FSP-AUS-002": [
    "Blutprobe",
    "Blutabnahme",
    "Morgen nehmen wir um neun Uhr eine Blutprobe ab.",
    "Die Blutabnahme erfolgt morgen um neun Uhr.",
    "Das dauert nur ein paar Minuten.",
    "Der Vorgang dauert voraussichtlich wenige Minuten.",
    "Herzrasen",
    "Tachykardie",
  ],
};

export function tokensFor(topicCode: string | undefined, text: string) {
  if (!topicCode) return [];
  const matches =
    pronunciationTokens[topicCode]?.filter((token) => {
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      // Match complete German words/phrases so `fünf` does not also match
      // `fünfzig`, while single-letter spelling targets remain usable.
      return new RegExp(
        `(?:^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`,
        "iu",
      ).test(text);
    }) ?? [];
  const seen = new Set<string>();
  return matches.filter((token) => {
    const canonical = token.normalize("NFC").toLocaleLowerCase("de-DE");
    if (seen.has(canonical)) return false;
    seen.add(canonical);
    return true;
  });
}
const structuredMetadataKeys = new Set([
  "topic_id",
  "topic_code",
  "rubric_code",
  "source_codes",
  "quality_flags",
  "mode",
  "part",
  "options",
  "source_block",
]);
const structuredProtectedKeys = new Set([
  "answer",
  "answer_key",
  "correct_answer",
  "solution",
  "solution_json",
  "transcript",
  "hören_transcript",
  "hoeren_transcript",
  "patient_card",
  "model_answer",
  "model_after_submission",
  "post_submission_model",
  "guided_model_after_submission_not_assessed",
  "examiner_notes",
  "secret_payload",
]);
export function shouldRenderStructuredKey(
  key: string,
  revealProtected: boolean,
) {
  return (
    !structuredMetadataKeys.has(key) &&
    (revealProtected || !structuredProtectedKeys.has(key))
  );
}
export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose">
      <ReactMarkdown>{children}</ReactMarkdown>
    </div>
  );
}
export function Structured({
  value,
  topicCode,
  revealProtected = false,
  pronunciationEnabled = true,
}: {
  value: Json;
  topicCode?: string;
  /** Server-gated answers, transcripts, patient cards and model examples. */
  revealProtected?: boolean;
  /** Keep independent mastery recordings free of model audio until submission. */
  pronunciationEnabled?: boolean;
}) {
  if (value === null || typeof value === "boolean") return null;
  if (typeof value === "string" || typeof value === "number") {
    const text = String(value);
    const tokens = pronunciationEnabled ? tokensFor(topicCode, text) : [];
    return (
      <div className="structured-value">
        <Markdown>{text}</Markdown>
        {tokens.map((token) => (
          <InlinePronunciation key={token} text={token} />
        ))}
      </div>
    );
  }
  if (Array.isArray(value))
    return (
      <div className="stack">
        {value.map((v, i) => (
          <div className="example" key={i}>
            <Structured
              value={v}
              topicCode={topicCode}
              revealProtected={revealProtected}
              pronunciationEnabled={pronunciationEnabled}
            />
          </div>
        ))}
      </div>
    );
  const labels: Record<string, string> = {
    target: "Hedef",
    contrast: "Karşıt biçim",
    why: "Neden?",
    error: "Hata",
    fix: "Düzeltme",
    reason: "Açıklama",
    criteria: "Ölçütler",
    task: "Görev",
    prompt: "Görev",
    instructions: "Yönerge",
    patient: "Sentetik hasta",
    starter: "Başlangıç",
    transcript: "Dinleme metni",
    answer: "Yanıt",
    answer_key: "Cevap anahtarı",
    correct_answer: "Doğru yanıt",
    rationale: "Gerekçe",
    patient_card: "Hasta kartı",
    model_opening: "Model başlangıç",
    model_answer: "Model yanıt",
    model_after_submission: "Teslimden sonra model",
    post_submission_model: "Teslimden sonra model",
    guided_model_after_submission_not_assessed:
      "Teslimden sonra puan dışı model",
  };
  return (
    <div className="stack">
      {Object.entries(value)
        .filter(([k]) => shouldRenderStructuredKey(k, revealProtected))
        .map(([k, v]) => (
          <div key={k}>
            {labels[k] && <h3>{labels[k]}</h3>}
            <Structured
              value={v}
              topicCode={topicCode}
              revealProtected={revealProtected}
              pronunciationEnabled={pronunciationEnabled}
            />
          </div>
        ))}
    </div>
  );
}
