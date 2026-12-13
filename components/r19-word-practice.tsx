"use client";
import { useEffect, useRef, useState } from "react";
import type {
  PersonalRecord,
  WordCard,
  WordMode,
  WordReview,
} from "@/lib/r19/personal-learning-types";
import { post } from "@/lib/client-http";
import {
  acknowledgeWordReview,
  deviceStudyEpoch,
  draftKey,
  rememberWordReview,
  useDraftText,
} from "@/lib/local-drafts";
import { patientIdentifierSignals } from "@/lib/validation/privacy";
import { WordGrammar } from "./r19-word-capture";
import { DraftSyncNotice } from "./draft-sync-notice";

const ratings = ["Hatırlayamadım", "Zorlandım", "Hatırladım", "Kolaydı"];
const usageRatings = ["Yardım gerekti", "Zorlandım", "Yazabildim", "Kolaydı"];
export function R19WordPractice({
  record,
  editionId,
  mode,
  scope,
  onDone,
  onBusyChange,
  onReviewed,
}: {
  record: PersonalRecord<WordCard>;
  editionId: string;
  mode: WordMode;
  scope: string;
  onBusyChange?: (busy: boolean) => void;
  onReviewed?: () => Promise<void>;
  onDone?: (key: string) => Promise<void> | void;
}) {
  const draft = useDraftText(
    draftKey(scope, "word:" + record.key + ":" + mode),
  );
  const [revealed, setRevealed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [saved, setSaved] = useState<PersonalRecord<WordReview> | null>(null);
  const [followupError, setFollowupError] = useState("");
  const inFlight = useRef(false);
  const resultNotice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);
  useEffect(() => {
    if (saved) resultNotice.current?.focus();
  }, [saved]);
  const card = record.value;
  if (!card) return <p className="muted">Bu ifade defterinden kaldırılmış.</p>;
  const result = saved?.value;
  const signals = patientIdentifierSignals(draft.value);
  async function finish(key: string) {
    setFollowupError("");
    try {
      await onReviewed?.();
      await onDone?.(key);
    } catch {
      setFollowupError(
        onDone
          ? "Tekrarın kaydedildi. Çalışma sırası güncellenemedi."
          : "Tekrarın kaydedildi. Kartın güncel hâli şu anda açılamadı.",
      );
    }
  }
  async function retryFinish() {
    if (!saved || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await finish(saved.key);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function submit(rating: number) {
    if (
      !card ||
      inFlight.current ||
      saved ||
      signals.length ||
      (mode !== "recognition" && draft.value.trim().length < 2)
    )
      return;
    const response = draft.value;
    const epoch = deviceStudyEpoch();
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const intent = await rememberWordReview(
        scope,
        `${editionId}:${record.key}:${mode}`,
        JSON.stringify([response.trim(), rating]),
        epoch,
      );
      if (!intent) return;
      const reply = await post<PersonalRecord<WordReview>>("/api/r19/words", {
        editionId,
        action: "review",
        key: record.key,
        mode,
        response,
        rating,
        requestId: intent.requestId,
      });
      if (!reply?.value || reply.key !== intent.requestId)
        throw Error(
          "Tekrarın sonucu alınamadı. Aynı yanıtla tekrar deneyebilirsin.",
        );
      if (deviceStudyEpoch() !== epoch) return;
      acknowledgeWordReview(intent, epoch);
      setSaved(reply);
      draft.clearSaved();
      await finish(reply.key);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="word-practice stack" aria-label="Kelime çalışması">
      <p>
        {mode === "usage"
          ? "Bu ifadeyle kendi Almanca cümleni yazabilirsin."
          : "Bu anlamı Almanca nasıl ifade edersin?"}
      </p>
      {mode !== "usage" && (
        <p className="word-meaning">{card.profile.meaningTr}</p>
      )}
      {(mode === "usage" || revealed || result) && (
        <div>
          <p className="word-expression" lang="de">
            {card.phrase}
          </p>
          <WordGrammar profile={card.profile} />
          {card.profile.exampleDe && <p lang="de">{card.profile.exampleDe}</p>}
        </div>
      )}
      {mode === "recognition" ? (
        !revealed &&
        !result && (
          <button
            className="button secondary"
            onClick={() => setRevealed(true)}
          >
            İfadeyi göster
          </button>
        )
      ) : !saved ? (
        <label className="field">
          <span>Yanıtın</span>
          <textarea
            rows={mode === "usage" ? 3 : 2}
            value={draft.value}
            maxLength={12000}
            disabled={busy}
            lang="de"
            onChange={(e) => {
              draft.change(
                e.target.value,
                !patientIdentifierSignals(e.target.value).length,
              );
            }}
          />
        </label>
      ) : null}
      {signals.length > 0 && (
        <p role="alert" className="alert danger">
          Kişisel hasta bilgisi yerine anonim bir örnek kullanabilirsin.
        </p>
      )}
      {!saved && <DraftSyncNotice draft={draft} disabled={busy} />}
      {(mode !== "recognition" || revealed) && !saved && (
        <fieldset
          className="word-rating"
          disabled={
            busy ||
            !!signals.length ||
            (mode !== "recognition" && draft.value.trim().length < 2)
          }
        >
          <legend>
            {mode === "usage"
              ? "Cümleyi kurmak nasıldı?"
              : "Ne kadar hatırladın?"}
          </legend>
          <div>
            {(mode === "usage" ? usageRatings : ratings).map(
              (label, rating) => (
                <button
                  key={label}
                  type="button"
                  className="button secondary"
                  onClick={() => void submit(rating)}
                >
                  {label}
                </button>
              ),
            )}
          </div>
        </fieldset>
      )}
      {busy && !saved && (
        <p role="status" className="muted">
          {mode === "usage"
            ? "Cümlen değerlendiriliyor…"
            : "Tekrarın kaydediliyor…"}
        </p>
      )}
      {result && (
        <div
          className="word-result"
          role="status"
          ref={resultNotice}
          tabIndex={-1}
        >
          {mode === "usage" && (
            <p lang="de" className="word-example">
              {result.response}
            </p>
          )}
          {result.correct !== null && (
            <p>
              {result.correct ? "Yazdığın ifade doğru." : "Kaydettiğin ifade: "}
              <span lang="de">{!result.correct && card.phrase}</span>
            </p>
          )}
          {result.feedback && (
            <>
              <p>{result.feedback.summaryTr}</p>
              {result.feedback.correctedDe &&
                result.feedback.correctedDe !== result.response && (
                  <p lang="de">{result.feedback.correctedDe}</p>
                )}
              <p>{result.feedback.nextTryTr}</p>
            </>
          )}
          {!result.feedback && <p className="muted">Bu tekrar kaydedildi.</p>}
        </div>
      )}
      {error && (
        <p role="alert" className="alert danger">
          {error}
        </p>
      )}
      {followupError && (
        <div className="stack">
          <p role="alert" className="alert danger">
            {followupError}
          </p>
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => void retryFinish()}
          >
            {busy
              ? "Güncelleniyor…"
              : onDone
                ? "Çalışma sırasını güncelle"
                : "Kartı yenile"}
          </button>
        </div>
      )}
      {result && !onDone && !busy && !followupError && (
        <button
          className="button quiet"
          onClick={() => {
            setSaved(null);
            setRevealed(false);
            draft.reset("");
          }}
        >
          Yeni deneme
        </button>
      )}
    </section>
  );
}
