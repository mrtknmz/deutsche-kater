"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "@/components/study-link";
import { post } from "@/lib/client-http";
import { draftKey, useDraftText } from "@/lib/local-drafts";
import { patientIdentifierSignals } from "@/lib/validation/privacy";
import type {
  FollowupReply,
  FollowupPreparation,
  FollowupSubmission,
  FollowupTask,
  FollowupWork,
  PersonalRecord,
} from "@/lib/r19/personal-learning-types";
import { DraftSyncNotice } from "./draft-sync-notice";

const repeatTime = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Istanbul",
});

function ReviewTime({ date }: { date: string }) {
  return Number.isFinite(Date.parse(date)) ? (
    <time dateTime={date}>{repeatTime.format(new Date(date))}</time>
  ) : (
    <>Tarih açılamadı</>
  );
}

function useReviewDue(date: string | undefined) {
  const due = date ? Date.parse(date) : NaN;
  const subscribe = useCallback(
    (notify: () => void) => {
      let timer: number | undefined;
      function schedule() {
        window.clearTimeout(timer);
        const remaining = due - Date.now();
        if (remaining > 0)
          timer = window.setTimeout(wake, Math.min(remaining, 2_147_483_647));
      }
      function wake() {
        schedule();
        notify();
      }
      schedule();
      window.addEventListener("focus", wake);
      return () => {
        window.clearTimeout(timer);
        window.removeEventListener("focus", wake);
      };
    },
    [due],
  );
  return useSyncExternalStore(
    subscribe,
    () => Date.now() >= due,
    () => false,
  );
}

function FeedbackText({
  response,
  feedback,
  showAnswer,
}: Pick<FollowupReply, "response" | "feedback"> & { showAnswer?: boolean }) {
  const corrected = feedback.correctedDe.trim();
  return (
    <>
      {showAnswer && <p lang="de">{response}</p>}
      <p>{feedback.summaryTr}</p>
      {corrected && corrected !== response.trim() && (
        <p lang="de">{corrected}</p>
      )}
      {feedback.nextTryTr && <p>{feedback.nextTryTr}</p>}
    </>
  );
}

function FollowupQuestion({
  record,
  editionId,
  scope,
  stage,
  practiceOnly,
  id,
  onSaved,
  onDone,
  onBusyChange,
}: {
  record: PersonalRecord<FollowupTask>;
  editionId: string;
  scope: string;
  stage: number;
  practiceOnly: boolean;
  id: string;
  onSaved?: (saved: FollowupSubmission) => void;
  onBusyChange?: (busy: boolean) => void;
  onDone?: (key: string) => Promise<void> | void;
}) {
  const draft = useDraftText(
    draftKey(
      scope,
      "followup:" + record.key + ":" + (practiceOnly ? "early" : stage),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<FollowupSubmission | null>(null);
  const [locked, setLocked] = useState(false);
  const active = useRef(false);
  const request = useRef<{ text: string; id: string } | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);
  useEffect(() => {
    if (practiceOnly) input.current?.focus();
  }, [practiceOnly]);
  if (!record.value) return null;
  const signals = patientIdentifierSignals(draft.value);
  return (
    <div id={id} className="targeted-question stack">
      {practiceOnly && (
        <p className="muted">Bu deneme tekrar tarihini değiştirmez.</p>
      )}
      <p className="targeted-prompt">{record.value.questions[stage]}</p>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            active.current ||
            locked ||
            signals.length ||
            draft.value.trim().length < 3
          )
            return;
          const response = draft.value.trim();
          if (request.current?.text !== response)
            request.current = { text: response, id: crypto.randomUUID() };
          active.current = true;
          setBusy(true);
          setError("");
          try {
            const saved = await post<FollowupSubmission>("/api/r19/followup", {
              editionId,
              action: "respond",
              key: record.key,
              stage,
              ...(practiceOnly ? { practiceOnly: true } : {}),
              response,
              requestId: request.current.id,
            });
            if (
              !saved.value ||
              saved.value.stage !== stage ||
              saved.value.taskKey !== record.key ||
              saved.practiceOnly !== practiceOnly ||
              saved.task?.key !== record.key
            )
              throw new Error(
                "Yanıt kaydı açılamadı. Yazdıkların burada duruyor; yeniden deneyebilirsin.",
              );
            setResult(saved);
            draft.clearSaved();
            onSaved?.(saved);
            if (onDone && !practiceOnly) {
              await onDone(saved.key);
              setLocked(true);
            }
          } catch (err) {
            setError(
              err instanceof TypeError || err instanceof SyntaxError
                ? "Bağlantı tamamlanamadı. Yanıtın burada duruyor; yeniden deneyebilirsin."
                : (err as Error).message,
            );
          } finally {
            active.current = false;
            setBusy(false);
          }
        }}
      >
        <label className="field">
          <span>Yanıtın</span>
          <textarea
            ref={input}
            rows={4}
            value={draft.value}
            lang="de"
            maxLength={12000}
            disabled={busy || locked}
            onChange={(e) => {
              draft.change(
                e.target.value,
                !patientIdentifierSignals(e.target.value).length,
              );
              setResult(null);
            }}
          />
        </label>
        {signals.length > 0 && (
          <p role="alert" className="alert danger">
            Kişisel hasta bilgisi yerine anonim bir örnek kullanabilirsin.
          </p>
        )}
        <DraftSyncNotice draft={draft} disabled={busy || locked} />
        {!locked && (
          <button
            className="button"
            disabled={busy || !!signals.length || draft.value.trim().length < 3}
          >
            {busy ? "Yanıtın inceleniyor…" : "Yanıtımı incele"}
          </button>
        )}
      </form>
      {result?.value && (
        <section className="word-result" role="status">
          <FeedbackText {...result.value} />
          <p className="muted">
            {practiceOnly
              ? "Erken denemen kaydedildi. Tekrar tarihin aynı."
              : "Yanıtın kaydedildi."}
          </p>
          {!practiceOnly && result.task.value && (
            <p className="muted">
              Sonraki tekrar: <ReviewTime date={result.task.value.dueAt} />
            </p>
          )}
        </section>
      )}
      {error && (
        <p className="alert danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function R19TargetedWork({
  editionId,
  scope,
  attemptId,
  initialTask,
  stage,
  onDone,
  onBusyChange,
}: {
  editionId: string;
  scope: string;
  attemptId?: number;
  initialTask?: PersonalRecord<FollowupTask>;
  stage?: number;
  onBusyChange?: (busy: boolean) => void;
  onDone?: (key: string) => Promise<void> | void;
}) {
  const [work, setWork] = useState<FollowupWork>({
    task: initialTask ?? null,
    practice: null,
    preparation: initialTask?.value ? "ready" : "idle",
  });
  const [busy, setBusy] = useState(false);
  const [loadState, setLoadState] = useState<"pending" | "ready" | "failed">(
    initialTask ? "ready" : "pending",
  );
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [error, setError] = useState("");
  const [early, setEarly] = useState(false);
  const [reviewShown, setReviewShown] = useState("");
  const requestId = useRef<string | null>(null);
  const prepareActive = useRef(false);
  const questionId = useId();
  useEffect(() => {
    if (!attemptId || initialTask) return;
    const controller = new AbortController();
    let timer: number | undefined;
    let waitingSince = 0;
    let failures = 0;
    let running = false;
    let phase: FollowupWork["preparation"] | undefined;
    const queue = (ms: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void check(), ms);
    };
    async function check() {
      if (running || controller.signal.aborted) return;
      running = true;
      try {
        const r = await fetch(
          "/api/r19/followup?attempt=" + attemptId + "&withPractice=1",
          {
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(12_000),
            ]),
            cache: "no-store",
          },
        );
        if (!r.ok) throw new Error("Önceki çalışma açılamadı.");
        const data = (await r.json()) as FollowupWork;
        if (controller.signal.aborted) return;
        phase = data.preparation ?? (data.task?.value ? "ready" : "idle");
        setWork({ ...data, preparation: phase });
        setLoadState("ready");
        setError("");
        failures = 0;
        if (phase === "preparing") {
          waitingSince ||= Date.now();
          const elapsed = Date.now() - waitingSince;
          if (elapsed < 142_000) queue(elapsed < 20_000 ? 1500 : 3500);
          else {
            setError("Hazırlık durumu güncellenemedi.");
            setLoadState("failed");
          }
        }
      } catch {
        if (controller.signal.aborted) return;
        if (phase === "preparing" && ++failures < 2) queue(1800);
        else {
          setError("Önceki çalışma açılamadı.");
          setLoadState("failed");
        }
      } finally {
        running = false;
      }
    }
    const onFocus = () => {
      if (phase === "idle" && !prepareActive.current) void check();
    };
    void check();
    window.addEventListener("focus", onFocus);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [attemptId, initialTask, loadAttempt]);

  const { task, practice } = work;
  const value = task?.value;
  const due = useReviewDue(value?.dueAt);
  const selectedStage = stage ?? value?.stage;
  const stageMatches = !!value && selectedStage === value.stage;
  const ready = stageMatches && (selectedStage === 0 || due);
  const practiceOnly = !initialTask && selectedStage === 1 && early;
  const previous = value?.lastReview;

  return (
    <section
      className="targeted-work stack"
      aria-label="Bu konudan yeni bir deneme"
    >
      {!initialTask && <h2>Bu konudan yeni bir deneme</h2>}
      {loadState === "pending" && (
        <p className="muted" role="status">
          Önceki çalışma açılıyor…
        </p>
      )}
      {loadState === "failed" && (
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            setLoadState("pending");
            setError("");
            setLoadAttempt((attempt) => attempt + 1);
          }}
        >
          Yeniden aç
        </button>
      )}
      {!value && loadState === "ready" && work.preparation === "preparing" && (
        <p className="muted" role="status">
          Yeni çalışma hazırlanıyor…
        </p>
      )}
      {!value && loadState === "ready" && work.preparation === "retryable" && (
        <p className="muted" role="status">
          Çalışma hazırlanamadı. Yeniden deneyebilirsin.
        </p>
      )}
      {!value &&
        loadState === "ready" &&
        attemptId &&
        work.preparation !== "preparing" && (
          <div>
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={async () => {
                if (prepareActive.current) return;
                prepareActive.current = true;
                requestId.current ??= crypto.randomUUID();
                setBusy(true);
                setError("");
                try {
                  const created = await post<FollowupPreparation>(
                    "/api/r19/followup",
                    {
                      editionId,
                      action: "prepare",
                      attemptId,
                      requestId: requestId.current,
                      background: true,
                    },
                  );
                  setWork({ ...created, practice: null });
                  if (created.preparation === "preparing")
                    setLoadAttempt((attempt) => attempt + 1);
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  prepareActive.current = false;
                  setBusy(false);
                }
              }}
            >
              {busy
                ? "Yeni çalışma hazırlanıyor…"
                : work.preparation === "retryable"
                  ? "Yeniden dene"
                  : "Farklı bir soru hazırla"}
            </button>
          </div>
        )}
      {task && value && (
        <>
          <p className="targeted-explanation">{value.explanationTr}</p>
          <Link
            className="text-link"
            href={`/learn/${value.source.topicCode}#${value.source.sourceId}`}
          >
            İlgili açıklamayı aç →
          </Link>
          {!initialTask && previous && previous.key === reviewShown && (
            <section className="word-result" role="status">
              <FeedbackText {...previous} showAnswer />
              <p className="muted">Yanıtın kaydedildi.</p>
            </section>
          )}
          {value.stage === 1 && (!initialTask || !ready) && (
            <p className="muted">
              {due ? (
                "Planlı tekrar hazır."
              ) : (
                <>
                  Sonraki tekrar: <ReviewTime date={value.dueAt} />
                </>
              )}
            </p>
          )}
          {!initialTask && value.stage === 1 && (!due || practiceOnly) && (
            <div>
              <button
                type="button"
                className="button secondary"
                aria-expanded={practiceOnly}
                aria-controls={practiceOnly ? questionId : undefined}
                onClick={() => setEarly(!practiceOnly)}
              >
                {practiceOnly
                  ? due
                    ? "Planlı tekrara geç"
                    : "Erken denemeyi kapat"
                  : "Şimdi dene"}
              </button>
            </div>
          )}
          {!stageMatches && (
            <p className="muted" role="status">
              Bu soru başka bir aşamaya geçti.
            </p>
          )}
          {stageMatches &&
            (ready || practiceOnly) &&
            selectedStage !== undefined && (
              <FollowupQuestion
                key={task.key + ":" + selectedStage + ":" + practiceOnly}
                record={task}
                editionId={editionId}
                scope={scope}
                stage={selectedStage}
                practiceOnly={practiceOnly}
                id={questionId}
                onDone={onDone}
                onBusyChange={onBusyChange}
                onSaved={
                  initialTask
                    ? undefined
                    : (saved) => {
                        if (saved.practiceOnly) {
                          setWork((current) => ({
                            ...current,
                            practice: saved,
                          }));
                        } else {
                          setWork((current) => ({
                            ...current,
                            task: saved.task,
                          }));
                          setReviewShown(saved.key);
                          setEarly(false);
                        }
                      }
                }
              />
            )}
          {!initialTask && previous && previous.key !== reviewShown && (
            <details className="targeted-previous">
              <summary>Son planlı yanıtın</summary>
              <FeedbackText {...previous} showAnswer />
            </details>
          )}
          {!initialTask && !practiceOnly && practice?.value && (
            <details className="targeted-previous">
              <summary>Son erken denemen</summary>
              <FeedbackText {...practice.value} showAnswer />
            </details>
          )}
        </>
      )}
      {error && (
        <p className="alert danger" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
