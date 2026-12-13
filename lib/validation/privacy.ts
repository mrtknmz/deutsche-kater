/** Deliberately conservative indicators, not a guarantee of anonymization. */
export function patientIdentifierSignals(text: string): string[] {
  const rules: [string, RegExp][] = [
    ["E-posta adresi", /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i],
    [
      "Telefon numarası",
      /(?:\+\d[\d ()-]{8,}\d|\b0\d{2,4}[ /-]\d[\d /-]{5,}\d)\b/,
    ],
    [
      "Kimlik / hasta numarası",
      /\b(?:\d{11}|(?:patienten?(?:nummer|[ -]?id)|tc\s*kimlik|versichertennummer|aktenzeichen)\s*[:#]?\s*[A-Z0-9-]{4,})\b/i,
    ],
    [
      "Tam doğum tarihi",
      /\b(?:geboren|geb\.?|geburtsdatum|doğum tarihi|date of birth|dob)\s*[: ]\s*\d{1,4}[./-]\d{1,2}[./-]\d{1,4}\b/i,
    ],
    [
      "Açık adres",
      /\b(?:straße|strasse|str\.|sokak|sok\.|cadde|caddesi|mahalle|mah\.)\s*\d|\b\d{5}\s+[A-ZÄÖÜ][a-zäöüß]+\s*,?\s*\w+(?:straße|strasse)/i,
    ],
    [
      "Gerçek hasta bilgisi",
      /\b(?:gerçek hastam|hastamın adı|real patient|echte[nrsm]? patient|patientenname\s*:|ad[ıi]\s*soyad[ıi]\s*:)/i,
    ],
  ];
  return rules
    .filter(([, pattern]) => pattern.test(text))
    .map(([label]) => label);
}
export const PRIVACY_NOTICE =
  "Yalnızca sentetik / anonimleştirilmiş vaka çalışması. Kimliği belirlenebilir gerçek hasta bilgisi girmeyin.";
export const PRIVACY_LIMIT =
  "Otomatik kontrol tüm tanımlayıcıları bulamaz; anonimleştirme garantisi vermez.";
