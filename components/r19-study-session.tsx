"use client";
import { useEffect, useRef, useState } from "react";
import Link from "@/components/study-link";
import { post } from "@/lib/client-http";
import type { R19Catalog, R19Practice } from "@/lib/r19/types";
import {
  resolveStudyScope,
  studyScopeKey,
  type StudyScope,
} from "@/lib/r19/study-selection";
import { TopicPicker } from "./topic-picker";
import type {
  PersonalRecord,
  StudyItem,
  StudySession,
  WordCard,
  FollowupTask,
} from "@/lib/r19/personal-learning-types";
import { R19PracticeActivities } from "./r19-practice";
import { R19WordPractice } from "./r19-word-practice";
import { R19TargetedWork } from "./r19-targeted-work";
type Current = {
  item: StudyItem;
  practice?: R19Practice;
  word?: PersonalRecord<WordCard>;
  task?: PersonalRecord<FollowupTask>;
} | null;
export type StudyPayload = {
  session: PersonalRecord<StudySession> | null;
  current: Current;
};

export function R19StudySession({
  initial,
  editionId,
  scope,
  initialMode,
  catalog,
  initialScope,
}: {
  initial: StudyPayload;
  editionId: string;
  scope: string;
  initialMode: "mixed" | "reviews" | "words" | "mistakes";
  catalog: R19Catalog;
  initialScope: StudyScope;
}) {
  const [selection, setSelection] = useState<StudyScope>(
    initialScope.kind === "all"
      ? (initial.session?.value?.scope ?? initialScope)
      : initialScope,
  );
  const [data, setData] = useState(initial),
    [count, setCount] = useState(initial.session?.value?.requestedCount ?? 5),
    [mode, setMode] = useState(initialMode);
  const [itemBusy, setItemBusy] = useState(false),
    [recoveryError, setRecoveryError] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [replace, setReplace] = useState(false),
    [next, setNext] = useState<StudyPayload | null>(null);
  const [recovering, setRecovering] = useState(!!initial.session),
    [retryRecovery, setRetryRecovery] = useState(0);
  const startId = useRef<string | null>(null);
  const chapterId =
    selection.kind === "chapter"
      ? selection.chapterId
      : selection.kind === "topic"
        ? (catalog.topics.find((t) => t.code === selection.topicCode)
            ?.chapter_id ?? "")
        : "";
  const selectScope = (value: StudyScope) => {
    setSelection(value);
    startId.current = null;
    setError("");
  };
  const session = data.session,
    run = session?.value,
    current = data.current;
  useEffect(() => {
    const sessionKey = initial.session?.key;
    if (!sessionKey) {
      void Promise.resolve().then(() => setRecovering(false));
      return;
    }
    let cancelled = false;
    void Promise.resolve().then(async () => {
      const storageKey = "dk:r19:session-pending:" + scope + ":" + sessionKey;
      try {
        const raw = localStorage.getItem(storageKey);
        if (!raw) return;
        let saved;
        try {
          saved = JSON.parse(raw);
        } catch {
          localStorage.removeItem(storageKey);
          return;
        }
        if (
          saved.editionId !== editionId ||
          saved.sessionKey !== sessionKey ||
          saved.action !== "complete" ||
          typeof saved.itemId !== "string" ||
          typeof saved.evidenceKey !== "string"
        ) {
          localStorage.removeItem(storageKey);
          return;
        }
        const recovered = await post<StudyPayload>("/api/r19/study", saved);
        localStorage.removeItem(storageKey);
        if (!cancelled) {
          setData(recovered);
          setNext(null);
          setError("");
        }
      } catch {
        if (!cancelled) {
          setRecoveryError(true);
          setError(
            "Yanıtın kaydedilmiş olabilir; çalışma sırası henüz eşitlenemedi. Yeniden bağlanabilirsin.",
          );
        }
      } finally {
        if (!cancelled) setRecovering(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [initial.session?.key, scope, editionId, retryRecovery]);
  const onEvidence = async (evidenceKey: string) => {
    if (!session || !current) return;
    const body = {
      editionId,
      action: "complete",
      sessionKey: session.key,
      itemId: current.item.id,
      evidenceKey,
      skipped: false,
    };
    try {
      localStorage.setItem(
        "dk:r19:session-pending:" + scope + ":" + session.key,
        JSON.stringify(body),
      );
    } catch {}
    const completed = await post<StudyPayload>("/api/r19/study", body);
    try {
      localStorage.removeItem(
        "dk:r19:session-pending:" + scope + ":" + session.key,
      );
    } catch {}
    setNext(completed);
    setError("");
  };
  const start = async () => {
    if (busy) return;
    startId.current ??= crypto.randomUUID();
    setBusy(true);
    setRecoveryError(false);
    setError("");
    try {
      const value = await post<StudyPayload>("/api/r19/study", {
        editionId,
        action: "start",
        requestId: startId.current,
        count,
        mode,
        replace,
        scope: selection,
      });
      setData(value);
      setNext(null);
      setReplace(false);
      startId.current = null;
      if (value.session)
        history.replaceState(null, "", "/study?key=" + value.session.key);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="study-session" aria-busy={recovering}>
      {recovering && <p role="status">Çalışma eşitleniyor…</p>}
      <fieldset className="session-content" disabled={recovering}>
        {run?.status === "active" &&
          !replace &&
          initialScope.kind !== "all" &&
          studyScopeKey(run.scope) !== studyScopeKey(initialScope) && (
            <div className="alert session-existing">
              <p>
                Devam eden çalışman başka bir seçime ait. İstersen onu
                tamamlayabilir veya seçtiğin konularla yeni bir çalışma
                açabilirsin.
              </p>
              <button
                className="button secondary"
                disabled={busy || itemBusy}
                onClick={() => {
                  selectScope(initialScope);
                  setReplace(true);
                }}
              >
                Seçimimle yeni çalışma
              </button>
            </div>
          )}
        {run && !replace ? (
          <>
            <div className="session-heading">
              <div>
                <p className="session-count">
                  {run.completed.length} / {run.items.length}
                </p>
                <h2>{run.title}</h2>
                <p className="session-scope">
                  {resolveStudyScope(run.scope, catalog).label}
                </p>
              </div>
              <button
                className="button quiet"
                disabled={busy || itemBusy}
                onClick={() => setReplace(true)}
              >
                Yeni çalışma
              </button>
            </div>
            <progress
              aria-label="Çalışmadaki tamamlanan sorular"
              value={run.completed.length}
              max={run.items.length}
            />
            {run.requestedCount && run.items.length < run.requestedCount && (
              <p className="muted">
                Bu seçimde {run.items.length} uygun soru bulundu; çalışma bu
                sorulardan oluşuyor.
              </p>
            )}
            {run.status === "completed" ? (
              <section className="session-finished">
                <h2>Çalışma tamamlandı</h2>
                <p>
                  {run.completed.filter((c) => !c.skipped).length} yanıt
                  kaydedildi
                  {run.completed.some((c) => c.skipped)
                    ? `, ${run.completed.filter((c) => c.skipped).length} soru geçildi`
                    : ""}
                  .
                </p>
                <ul>
                  {run.items.map((item) => {
                    const done = run.completed.find(
                      (c) => c.itemId === item.id,
                    );
                    return (
                      <li key={item.id}>
                        <span>{item.title}</span>
                        {done?.skipped ? (
                          <small>Geçildi</small>
                        ) : (
                          <Link
                            className="text-link"
                            href={
                              item.kind === "exercise"
                                ? "/errors/" + done?.evidenceKey
                                : item.kind === "word"
                                  ? "/words?key=" + item.targetKey
                                  : "/practice?topic=" + item.topicCode
                            }
                          >
                            Aç →
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <Link className="button secondary" href="/today">
                  Bugün’e dön
                </Link>
              </section>
            ) : current ? (
              <>
                <div className="session-current-heading">
                  <h2>{current.item.title}</h2>
                  <Link
                    href={"/learn/" + current.item.topicCode}
                    className="text-link"
                  >
                    İlgili ders →
                  </Link>
                </div>
                {current.item.kind === "exercise" && current.practice && (
                  <R19PracticeActivities
                    key={current.item.id}
                    practice={current.practice}
                    latest={{}}
                    draftScope={scope}
                    onOutcome={(r) => onEvidence(String(r.attemptId))}
                    onBusyChange={setItemBusy}
                    freezeAfterSave
                  />
                )}
                {current.item.kind === "word" && current.word && (
                  <R19WordPractice
                    key={current.item.id}
                    record={current.word}
                    editionId={editionId}
                    mode={current.item.mode}
                    scope={scope}
                    onDone={onEvidence}
                    onBusyChange={setItemBusy}
                  />
                )}
                {current.item.kind === "followup" && current.task && (
                  <R19TargetedWork
                    key={current.item.id}
                    editionId={editionId}
                    scope={scope}
                    initialTask={current.task}
                    stage={current.item.stage}
                    onDone={onEvidence}
                    onBusyChange={setItemBusy}
                  />
                )}
                <div className="session-next">
                  {next ? (
                    <button
                      className="button"
                      onClick={() => {
                        setData(next);
                        setNext(null);
                      }}
                    >
                      {next.session?.value?.status === "completed"
                        ? "Çalışmayı bitir"
                        : "Sonraki soru"}{" "}
                      →
                    </button>
                  ) : (
                    <button
                      className="button quiet"
                      disabled={busy || itemBusy}
                      onClick={async () => {
                        if (!session) return;
                        setBusy(true);
                        setError("");
                        try {
                          const saved = await post<StudyPayload>(
                            "/api/r19/study",
                            {
                              editionId,
                              action: "complete",
                              sessionKey: session.key,
                              itemId: current.item.id,
                              evidenceKey: "skipped",
                              skipped: true,
                            },
                          );
                          setData(saved);
                          setNext(null);
                        } catch (e) {
                          setError((e as Error).message);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Bu soruyu geç
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p className="muted">
                Çalışma yeniden açılabilir.{" "}
                <button className="text-link" onClick={() => location.reload()}>
                  Yenile
                </button>
              </p>
            )}
          </>
        ) : (
          <form
            className="session-start stack"
            onSubmit={(e) => {
              e.preventDefault();
              void start();
            }}
          >
            <h2>
              {replace && run?.status === "active"
                ? "Devam eden çalışmanın yerine yenisi açılsın mı?"
                : "Çalışma başlat"}
            </h2>
            <div className="session-options">
              <label className="field">
                <span>Bölüm</span>
                <select
                  value={chapterId}
                  disabled={busy || itemBusy}
                  onChange={(e) =>
                    selectScope(
                      e.target.value
                        ? { kind: "chapter", chapterId: e.target.value }
                        : { kind: "all" },
                    )
                  }
                >
                  <option value="">Tüm bölümler</option>
                  {catalog.chapters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {String(c.order).padStart(2, "0")} · {c.title}
                    </option>
                  ))}
                </select>
              </label>
              <TopicPicker
                catalog={{
                  ...catalog,
                  topics: catalog.topics.filter(
                    (t) => !chapterId || t.chapter_id === chapterId,
                  ),
                }}
                value={selection.kind === "topic" ? selection.topicCode : ""}
                disabled={busy || itemBusy}
                onChange={(topicCode) =>
                  selectScope(
                    topicCode
                      ? { kind: "topic", topicCode }
                      : chapterId
                        ? { kind: "chapter", chapterId }
                        : { kind: "all" },
                  )
                }
              />
              <label className="field">
                <span>Çalışma</span>
                <select
                  value={mode}
                  onChange={(e) => {
                    setMode(e.target.value as typeof mode);
                    startId.current = null;
                  }}
                  disabled={busy || itemBusy}
                >
                  <option value="mixed">Karma</option>
                  <option value="reviews">Bekleyen tekrarlar</option>
                  <option value="mistakes">Önceki hatalar</option>
                  <option value="words">Kelimeler</option>
                </select>
              </label>
              <label className="field">
                <span>Soru sayısı</span>
                <select
                  value={count}
                  onChange={(e) => {
                    setCount(Number(e.target.value));
                    startId.current = null;
                  }}
                  disabled={busy || itemBusy}
                >
                  {[5, 10, 15, 20].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="row">
              <button className="button" disabled={busy || itemBusy}>
                {busy ? "Çalışma açılıyor…" : "Başla"}
              </button>
              {run && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => setReplace(false)}
                  disabled={busy || itemBusy}
                >
                  Devam et
                </button>
              )}
            </div>
          </form>
        )}
      </fieldset>
      {error && (
        <p role="alert" className="alert danger">
          {error}{" "}
          {recoveryError && (
            <button
              type="button"
              className="text-link"
              onClick={() => {
                setRecovering(true);
                setRetryRecovery((n) => n + 1);
              }}
            >
              Yeniden bağlan
            </button>
          )}
        </p>
      )}
    </div>
  );
}
