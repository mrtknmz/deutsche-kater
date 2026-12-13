"use client";
import { useState } from "react";
import { Bookmark, Trash2 } from "lucide-react";
import Link from "@/components/study-link";
import { Empty } from "./ui";
import { personalRecord, wordCard } from "@/lib/r19/personal-learning-types";
import { post } from "@/lib/client-http";
import type {
  PersonalRecord,
  WordCard,
  WordMode,
} from "@/lib/r19/personal-learning-types";
import { WordGrammar } from "./r19-word-capture";
import { R19WordPractice } from "./r19-word-practice";

function WordEntry({
  entry,
  editionId,
  scope,
  initiallyOpen,
  onRemoved,
}: {
  entry: PersonalRecord<WordCard>;
  editionId: string;
  scope: string;
  initiallyOpen: boolean;
  onRemoved: () => void;
}) {
  const [record, setRecord] = useState(entry),
    [meaning, setMeaning] = useState(entry.value?.profile.meaningTr ?? "");
  const [mode, setMode] = useState<WordMode | null>(null),
    [confirm, setConfirm] = useState(false),
    [busy, setBusy] = useState(false),
    [practicing, setPracticing] = useState(false),
    [error, setError] = useState("");
  const card = record.value;
  if (!card) return null;
  async function refreshRecord() {
    setBusy(true);
    try {
      const response = await fetch("/api/r19/words?key=" + record.key, {
        cache: "no-store",
      });
      if (!response.ok)
        throw Error(
          "Tekrarın kaydedildi. Kartın güncel hâli şu anda açılamadı; yeniden deneyebilirsin.",
        );
      const next = personalRecord
        .extend({ value: wordCard.nullable() })
        .parse(await response.json());
      setRecord(next);
      setError("");
      if (next.value === null) onRemoved();
      setMeaning((value) =>
        value === card?.profile.meaningTr
          ? (next.value?.profile.meaningTr ?? "")
          : value,
      );
    } finally {
      setBusy(false);
    }
  }

  async function save(favorite: boolean) {
    if (!card) return;
    setBusy(true);
    setError("");
    try {
      setRecord(
        await post("/api/r19/words", {
          editionId,
          action: "save",
          topicCode: card.source.topicCode,
          sourceId: card.source.sourceId,
          sourceHash: card.source.sourceHash,
          phrase: card.phrase,
          profile: { ...card.profile, meaningTr: meaning },
          favorite,
          expectedRevision: record.revision,
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <li>
      <details className="word-entry" open={initiallyOpen || undefined}>
        <summary>
          <span>
            <strong lang="de">{card.phrase}</strong>
            <small>{card.profile.meaningTr}</small>
          </span>
          <span className="word-due">
            {card.favorite && <Bookmark size={14} aria-label="Sık çalışılan" />}
            {card.nextReviewAt <= new Date().toISOString()
              ? "Tekrar zamanı"
              : "Kaydedildi"}
          </span>
        </summary>
        <div className="word-entry-body stack">
          <WordGrammar profile={card.profile} />
          {card.profile.explanationTr && <p>{card.profile.explanationTr}</p>}
          {card.profile.exampleDe && (
            <p className="word-example" lang="de">
              {card.profile.exampleDe}
            </p>
          )}
          <Link
            className="text-link"
            href={`/learn/${card.source.topicCode}#${card.source.sourceId}`}
          >
            Kaynak cümleyi aç →
          </Link>
          <div className="word-mode-select" aria-label="Çalışma biçimi">
            {(
              [
                ["recognition", "Hatırlama"],
                ["writing", "Yazma"],
                ["usage", "Cümlede kullanma"],
              ] as const
            ).map(([key, label]) => (
              <button
                className="button secondary"
                aria-pressed={mode === key}
                disabled={practicing}
                key={key}
                onClick={() => setMode(mode === key ? null : key)}
              >
                {label}
              </button>
            ))}
          </div>
          {mode && (
            <R19WordPractice
              key={record.key + mode}
              record={record}
              editionId={editionId}
              scope={scope}
              mode={mode}
              onBusyChange={setPracticing}
              onReviewed={refreshRecord}
            />
          )}
          <details className="word-edit">
            <summary>Düzenle</summary>
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                void save(card.favorite);
              }}
            >
              <label className="field">
                <span>Türkçe anlamı</span>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={meaning}
                  required
                  disabled={busy}
                  onChange={(e) => setMeaning(e.target.value)}
                />
              </label>
              <div className="row">
                <button className="button" disabled={busy || !meaning.trim()}>
                  Kaydet
                </button>
                <button
                  type="button"
                  className="button quiet"
                  disabled={busy}
                  aria-pressed={card.favorite}
                  onClick={() => void save(!card.favorite)}
                >
                  <Bookmark size={15} aria-hidden />
                  {card.favorite
                    ? "Sık çalışılanlardan çıkar"
                    : "Sık çalışılanlara ekle"}
                </button>
                <button
                  type="button"
                  className="button quiet"
                  onClick={() => setConfirm(true)}
                  disabled={busy}
                >
                  <Trash2 size={15} aria-hidden />
                  Kaldır
                </button>
              </div>
            </form>
          </details>
          {confirm && (
            <div className="alert">
              <p>Bu ifade kelime defterinden kaldırılsın mı?</p>
              <div className="row">
                <button
                  className="button secondary"
                  onClick={() => setConfirm(false)}
                  disabled={busy}
                >
                  Vazgeç
                </button>
                <button
                  className="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError("");
                    try {
                      const removed = await post<PersonalRecord<WordCard>>(
                        "/api/r19/words",
                        {
                          editionId,
                          action: "remove",
                          key: record.key,
                          expectedRevision: record.revision,
                        },
                      );
                      setRecord(removed);
                      if (removed.value === null) onRemoved();
                    } catch (e) {
                      setError((e as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Kaldır
                </button>
              </div>
            </div>
          )}
          {error && (
            <p role="alert" className="alert danger">
              {error}{" "}
              <button
                className="text-link"
                onClick={async () => {
                  try {
                    const r = await fetch("/api/r19/words?key=" + record.key, {
                      cache: "no-store",
                    });
                    if (!r.ok) throw Error();
                    const next: PersonalRecord<WordCard> = await r.json();
                    setRecord(next);
                    setError("");
                  } catch {
                    setError(
                      "Güncel kayıt açılamadı. Yazdığın anlam burada duruyor.",
                    );
                  }
                }}
              >
                Güncel kaydı aç
              </button>
            </p>
          )}
        </div>
      </details>
    </li>
  );
}
export function R19Words({
  entries,
  editionId,
  scope,
  selectedKey,
}: {
  entries: PersonalRecord<WordCard>[];
  editionId: string;
  scope: string;
  selectedKey?: string;
}) {
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const visible = entries.filter(
    (entry) => !removed.has(entry.key + ":" + entry.revision),
  );
  if (!visible.length)
    return (
      <Empty>
        {selectedKey
          ? "Bu ifade defterinden kaldırıldı."
          : "Bu seçimde kelime kalmadı."}{" "}
        <Link className="text-link" href="/words">
          Tüm kelimeleri aç →
        </Link>
      </Empty>
    );
  return (
    <ul className="word-list">
      {visible.map((entry) => (
        <WordEntry
          key={entry.key}
          entry={entry}
          editionId={editionId}
          scope={scope}
          initiallyOpen={entry.key === selectedKey}
          onRemoved={() =>
            setRemoved((previous) =>
              new Set(previous).add(entry.key + ":" + entry.revision),
            )
          }
        />
      ))}
    </ul>
  );
}
