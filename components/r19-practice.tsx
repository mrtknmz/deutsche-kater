"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { R19Exercise, R19Practice } from "@/lib/r19/types";
import {
  r19AttemptOutcome,
  type R19AttemptOutcome,
  type R19OpenAttemptOutcome,
  type LatestPracticeResults,
} from "@/lib/r19/attempt-outcome";
import Link from "@/components/study-link";
import { R19AttemptFeedback } from "@/components/r19-attempt-feedback";
import { R19FeedbackRetry } from "@/components/r19-feedback-retry";
import { Markdown } from "./markdown";
import { patientIdentifierSignals } from "@/lib/validation/privacy";
import {
  acknowledgePracticeSubmission,
  deviceStudyEpoch,
  draftKey,
  rememberPracticeSubmission,
  useDraftText,
  type PracticeSubmissionIntent,
} from "@/lib/local-drafts";
import { DraftSyncNotice } from "./draft-sync-notice";

function Activity({
  item,
  practice,
  latest,
  draftScope,
  onOutcome,
  freezeAfterSave,
  onBusyChange,
}: {
  item: R19Exercise;
  practice: R19Practice;
  latest: LatestPracticeResults[string] | undefined;
  draftScope: string;
  onOutcome?: (outcome: R19AttemptOutcome) => void | Promise<void>;
  freezeAfterSave?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const draft = useDraftText(
    draftKey(draftScope, "practice:" + item.code + ":" + item.content_sha256),
  );
  const answer = draft.value;
  const [option, setOption] = useState<number | null>(null);
  const [confidence, setConfidence] = useState(2);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [locked, setLocked] = useState(false);
  const [result, setResult] = useState<R19AttemptOutcome | null>(null);
  const showFeedback = useCallback((ready: R19OpenAttemptOutcome) => {
    setResult((current) =>
      current?.attemptId === ready.attemptId ? ready : current,
    );
  }, []);
  const [evaluatedAnswer, setEvaluatedAnswer] = useState<string | null>(null);
  const started = useRef<number | null>(null);
  const request = useRef<{
    signature: string;
    body: Record<string, unknown>;
    intent: PracticeSubmissionIntent;
    epoch: number;
  } | null>(null);
  const active = useRef(false);
  const closed = item.kind === "closed";
  const answerIdentity = closed ? String(option) : answer.trim();
  const resultMatchesAnswer = evaluatedAnswer === answerIdentity;
  const signals = closed ? [] : patientIdentifierSignals(answer);
  const pending = !!(
    resultMatchesAnswer &&
    result &&
    "pending" in result &&
    result.pending
  );
  return (
    <section className="card r19-activity">
      <Markdown>{item.prompt_markdown}</Markdown>
      {item.instructions_tr && <p className="muted">{item.instructions_tr}</p>}
      <form
        className="stack"
        onFocus={() => {
          started.current ??= Date.now();
        }}
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            active.current ||
            pending ||
            stale ||
            locked ||
            signals.length ||
            (closed ? option === null : answer.trim().length < 3)
          )
            return;
          active.current = true;
          setBusy(true);
          setError("");
          const signature = JSON.stringify({
            option,
            answer: answer.trim(),
            confidence,
          });
          try {
            if (request.current?.signature !== signature) {
              const epoch = deviceStudyEpoch();
              const intent = await rememberPracticeSubmission(
                draftScope,
                item.code + ":" + item.content_sha256,
                signature,
                epoch,
                {
                  responseMs: closed
                    ? Math.min(
                        3600000,
                        Math.max(
                          0,
                          Date.now() - (started.current ?? Date.now()),
                        ),
                      )
                    : null,
                  retryOf:
                    result &&
                    "feedback" in result &&
                    result.feedback?.retryRequired
                      ? result.attemptId
                      : null,
                },
              );
              if (!intent) return;
              request.current = {
                signature,
                intent,
                epoch,
                body: {
                  editionId: practice.edition_id,
                  exerciseCode: item.code,
                  contentHash: item.content_sha256,
                  requestId: intent.requestId,
                  confidence,
                  ...(closed
                    ? { option, responseMs: intent.responseMs }
                    : { response: answer.trim(), retryOf: intent.retryOf }),
                },
              };
            }
            const submission = request.current;
            if (submission.epoch !== deviceStudyEpoch()) return;
            const response = await fetch(
              `/api/r19/practice/${closed ? "closed" : "open"}`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(submission.body),
              },
            );
            const data = await response.json();
            // A free written submission can be saved even when AI feedback is locked.
            const savedWithoutFeedback =
              !closed &&
              response.status === 402 &&
              data.code === "PREMIUM_REQUIRED" &&
              data.saved === true;
            if (!response.ok && !savedWithoutFeedback) {
              if (data.code === "MATERIAL_CHANGED") setStale(true);
              throw new Error(
                typeof data.error === "string"
                  ? data.error
                  : "Yanıt şu anda kaydedilemiyor. Yeniden deneyebilirsin.",
              );
            }
            const parsed = r19AttemptOutcome.safeParse(data);
            if (!parsed.success)
              throw new Error(
                "Yanıt kaydı okunamadı. Aynı yanıtla yeniden deneyebilirsin.",
              );
            if (submission.epoch !== deviceStudyEpoch()) return;
            acknowledgePracticeSubmission(submission.intent, submission.epoch);
            setResult(parsed.data);
            setEvaluatedAnswer(answerIdentity);
            if (!closed) draft.clearSaved();
            await onOutcome?.(parsed.data);
            if (freezeAfterSave) setLocked(true);
          } catch (failure) {
            setError(
              failure instanceof SyntaxError || failure instanceof TypeError
                ? "Bağlantı tamamlanamadı. Yanıtın burada duruyor; yeniden deneyebilirsin."
                : (failure as Error).message,
            );
          } finally {
            active.current = false;
            setBusy(false);
          }
        }}
      >
        {closed ? (
          <fieldset className="r19-options" disabled={busy || stale || locked}>
            <legend>Seçenekler</legend>
            {item.options.map((choice) => (
              <label
                key={choice.option_order}
                className={`r19-option${option === choice.option_order ? " selected" : ""}`}
              >
                <input
                  type="radio"
                  name={item.code}
                  value={choice.option_order}
                  checked={option === choice.option_order}
                  onChange={() => setOption(choice.option_order)}
                  required
                />
                <span>{choice.option_text}</span>
              </label>
            ))}
          </fieldset>
        ) : (
          <label className="field">
            <span>Yanıtın</span>
            <textarea
              value={answer}
              onChange={(event) =>
                draft.change(
                  event.target.value,
                  !patientIdentifierSignals(event.target.value).length,
                )
              }
              minLength={3}
              maxLength={12000}
              required
              disabled={busy || stale || locked}
            />
          </label>
        )}
        <label className="field r19-confidence">
          <span>Yanıtından ne kadar eminsin?</span>
          <select
            value={confidence}
            onChange={(event) => setConfidence(Number(event.target.value))}
            disabled={busy || stale || locked}
          >
            <option value={1}>Henüz emin değilim</option>
            <option value={2}>Biraz eminim</option>
            <option value={3}>Oldukça eminim</option>
            <option value={4}>Çok eminim</option>
          </select>
        </label>
        {signals.length > 0 && (
          <p role="alert" className="alert danger">
            Kişisel hasta bilgisi olabilir: {signals.join(", ")}. Anonim bir
            örnek kullanabiliriz.
          </p>
        )}
        <DraftSyncNotice draft={draft} disabled={busy || locked} />
        <button
          className="button"
          disabled={
            busy ||
            pending ||
            stale ||
            locked ||
            signals.length > 0 ||
            (closed ? option === null : answer.trim().length < 3)
          }
        >
          {busy
            ? "Yanıtın kaydediliyor…"
            : pending
              ? "Yanıt kaydedildi"
              : "Yanıtımı değerlendir"}
        </button>
        {error && (
          <p className="alert danger" role="alert">
            {error}
            {stale && (
              <>
                {" "}
                <a href={`/practice?goal=${practice.objective.code}`}>
                  Alıştırmayı yenile →
                </a>
              </>
            )}
          </p>
        )}
      </form>
      {result ? (
        <div role={pending ? undefined : "status"}>
          {resultMatchesAnswer ? (
            "pending" in result && result.pending ? (
              <R19FeedbackRetry
                key={result.attemptId}
                attemptId={result.attemptId}
                pendingLabel="Yanıtın kaydedildi. Yorum hazırlanıyor."
                initial={result}
                onReady={showFeedback}
              />
            ) : (
              <R19AttemptFeedback result={result} />
            )
          ) : (
            <p className="muted">
              Yanıtını değiştirdin. Yeni yanıt henüz değerlendirilmedi.
            </p>
          )}
          <Link className="text-link" href={`/errors/${result.attemptId}`}>
            Kaydedilen yanıt
          </Link>
        </div>
      ) : (
        latest &&
        (latest.canRequestFeedback ? (
          <section className="r19-previous-attempt" aria-label="Son yanıt">
            <R19FeedbackRetry
              key={latest.id}
              attemptId={latest.id}
              pendingLabel={"Son yanıt · " + latest.status}
            />
            <Link className="text-link" href={`/errors/${latest.id}`}>
              Yanıtı aç
            </Link>
          </section>
        ) : (
          <details className="r19-previous-attempt">
            <summary>Son yanıt · {latest.status}</summary>
            {latest.outcome && <R19AttemptFeedback result={latest.outcome} />}
            <Link className="text-link" href={`/errors/${latest.id}`}>
              Yanıtı aç
            </Link>
          </details>
        ))
      )}
    </section>
  );
}
export function R19PracticeActivities({
  practice,
  latest,
  draftScope,
  onOutcome,
  freezeAfterSave,
  onBusyChange,
}: {
  practice: R19Practice;
  latest: LatestPracticeResults;
  draftScope: string;
  onOutcome?: (outcome: R19AttemptOutcome) => void | Promise<void>;
  freezeAfterSave?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  return (
    <div className="stack">
      {practice.exercises.map((item) => (
        <Activity
          key={item.code + ":" + item.content_sha256}
          item={item}
          practice={practice}
          latest={latest[item.code]}
          draftScope={draftScope}
          onOutcome={onOutcome}
          freezeAfterSave={freezeAfterSave}
          onBusyChange={onBusyChange}
        />
      ))}
    </div>
  );
}
