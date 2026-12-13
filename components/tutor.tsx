"use client";
import { ArrowUpRight, Plus, Send, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Markdown } from "./markdown";
import { TopicPicker } from "./topic-picker";
import { loadTutorConversation, TutorHistory } from "./tutor-history";
import { patientIdentifierSignals } from "@/lib/validation/privacy";
import { submitOnEnter } from "@/lib/forms";
import { tutorEvent } from "@/lib/r19/tutor";
import type {
  TutorConversation,
  TutorMessage,
  TutorSource,
} from "@/lib/r19/tutor";
import type { R19Catalog } from "@/lib/r19/types";
import {
  draftKey,
  removeLocalDraft,
  removeTutorDrafts,
  useDraftText,
} from "@/lib/local-drafts";
import { DraftSyncNotice } from "./draft-sync-notice";

type PendingTurn = {
  requestId: string;
  text: string;
  topic: string;
  assistantIndex: number;
};

function rememberConversation(thread: string | undefined, topic: string) {
  const next = new URLSearchParams(thread ? { thread } : { new: "1" });
  if (topic) next.set("topic", topic);
  const href = "/tutor?" + next;
  if (location.pathname + location.search !== href)
    history.replaceState(null, "", href);
}

const tutorDraftKey = (
  scope: string,
  thread: string | undefined,
  topic: string,
) => draftKey(scope, "tutor:" + (thread ?? "new:" + (topic || "all")));

function recoveredTurn(
  conversation: TutorConversation | null,
): PendingTurn | null {
  const pending = conversation?.pending;
  return pending
    ? {
        requestId: pending.requestId,
        text: pending.text,
        topic: pending.topicCode ?? "",
        assistantIndex: conversation.messages.length,
      }
    : null;
}

export function Tutor({
  initialConversation,
  initialTopic,
  catalog,
  draftScope,
}: {
  initialConversation: TutorConversation | null;
  initialTopic?: string;
  catalog: R19Catalog;
  draftScope: string;
}) {
  const [messages, setMessages] = useState<TutorMessage[]>(
    initialConversation?.messages ?? [],
  );
  const [topic, setTopic] = useState(initialTopic ?? "");
  const [busy, setBusy] = useState(false);
  const [preparingLabel, setPreparingLabel] = useState("Yanıt hazırlanıyor…");
  const [error, setError] = useState("");
  const [premiumRequired, setPremiumRequired] = useState(false);
  const [stale, setStale] = useState(false);
  const [threadId, setThreadId] = useState(initialConversation?.threadId);
  const currentDraftKey = tutorDraftKey(draftScope, threadId, topic);
  const draft = useDraftText(currentDraftKey);
  const message = draft.value;
  const [before, setBefore] = useState(initialConversation?.before ?? null);
  const pendingTurn = useRef<PendingTurn | null>(
    recoveredTurn(initialConversation),
  );
  const [retryAvailable, setRetryAvailable] = useState(
    !!initialConversation?.pending,
  );
  const activeRequest = useRef<AbortController | null>(null);
  const feedRef = useRef<HTMLElement>(null);
  const feedEndRef = useRef<HTMLDivElement>(null);
  const followChatRef = useRef(false);
  const signals = patientIdentifierSignals(message);
  const historyDialog = useRef<HTMLDialogElement>(null);
  const clearButton = useRef<HTMLButtonElement>(null);
  const clearRequest = useRef<AbortController | null>(null);
  const earlierRequest = useRef<AbortController | null>(null);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [earlierError, setEarlierError] = useState("");
  const [clearing, setClearing] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyNotice, setHistoryNotice] = useState("");
  const changing = busy || clearing || loadingEarlier;

  function resetConversation() {
    if (!threadId) draft.discard();
    setMessages([]);
    setThreadId(undefined);
    setBefore(null);
    pendingTurn.current = null;
    setRetryAvailable(false);
    followChatRef.current = false;
    setError("");
    setEarlierError("");
    setHistoryNotice("");
    rememberConversation(undefined, topic);
  }

  function reopenConversation(conversation: TutorConversation, focus?: string) {
    const nextTopic = focus ?? conversation.topicCode ?? "";
    setThreadId(conversation.threadId);
    setTopic(nextTopic);
    setMessages(conversation.messages);
    setBefore(conversation.before);
    pendingTurn.current = recoveredTurn(conversation);
    setRetryAvailable(!!conversation.pending);
    followChatRef.current = false;
    if (feedRef.current) feedRef.current.scrollTop = 0;
    setError("");
    setEarlierError("");
    setHistoryNotice("");
    rememberConversation(conversation.threadId, nextTopic);
  }

  async function loadEarlier() {
    if (
      !threadId ||
      !before ||
      activeRequest.current ||
      clearRequest.current ||
      earlierRequest.current
    )
      return;
    const request = new AbortController();
    earlierRequest.current = request;
    setLoadingEarlier(true);
    setEarlierError("");
    try {
      const earlier = await loadTutorConversation(
        threadId,
        request.signal,
        before,
      );
      if (request.signal.aborted || earlier.threadId !== threadId) return;
      followChatRef.current = false;
      setBefore(earlier.before);
      if (pendingTurn.current)
        pendingTurn.current.assistantIndex += earlier.messages.length;
      setMessages((current) => [...earlier.messages, ...current]);
    } catch {
      if (!request.signal.aborted)
        setEarlierError("Önceki mesajlar yüklenemedi. Yeniden deneyebilirsin.");
    } finally {
      if (earlierRequest.current === request) {
        earlierRequest.current = null;
        if (!request.signal.aborted) setLoadingEarlier(false);
      }
    }
  }

  async function clearHistory() {
    if (activeRequest.current || clearRequest.current || earlierRequest.current)
      return;
    const request = new AbortController();
    clearRequest.current = request;
    setClearing(true);
    setHistoryError("");
    try {
      const result = await fetch("/api/tutor/history", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ editionId: catalog.edition_id, confirm: true }),
        signal: request.signal,
      });
      const value = await result.json();
      if (!result.ok || value.cleared !== true)
        throw new Error(
          typeof value.error === "string"
            ? value.error
            : "Sohbet geçmişi temizlenemedi.",
        );
      removeTutorDrafts(draftScope);
      resetConversation();
      setHistoryNotice("Sohbet geçmişi temizlendi.");
      historyDialog.current?.close();
    } catch (failure) {
      if (!request.signal.aborted)
        setHistoryError(
          failure instanceof TypeError
            ? "Bağlantı kesildi. Yeniden deneyebilirsin."
            : (failure as Error).message,
        );
    } finally {
      clearRequest.current = null;
      if (!request.signal.aborted) setClearing(false);
    }
  }

  useEffect(
    () => () => {
      activeRequest.current?.abort();
      clearRequest.current?.abort();
      earlierRequest.current?.abort();
    },
    [],
  );
  useEffect(() => {
    if (!followChatRef.current) return;
    const feed = feedRef.current;
    if (feed && feed.scrollHeight > feed.clientHeight + 2)
      feed.scrollTop = feed.scrollHeight;
    else feedEndRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages]);

  async function sendMessage(forced?: PendingTurn) {
    const sent = (forced?.text ?? message).trim();
    const sendTopic = forced?.topic ?? topic;
    if (
      activeRequest.current ||
      clearRequest.current ||
      earlierRequest.current ||
      stale ||
      !sent ||
      patientIdentifierSignals(sent).length
    )
      return;
    const prior = forced ?? pendingTurn.current;
    const retry = prior?.text === sent && prior.topic === sendTopic;
    const turn: PendingTurn = retry
      ? prior
      : {
          requestId: crypto.randomUUID(),
          text: sent,
          topic: sendTopic,
          assistantIndex: messages.length + 1,
        };
    pendingTurn.current = turn;
    setRetryAvailable(false);
    let submittedThread = threadId;
    const controller = new AbortController();
    activeRequest.current = controller;
    setBusy(true);
    setPreparingLabel("Yanıt hazırlanıyor…");
    setError("");
    setHistoryNotice("");
    followChatRef.current = true;
    if (retry)
      setMessages((items) =>
        turn.assistantIndex >= items.length
          ? [...items, { role: "assistant", text: "" }]
          : items.map((item, index) =>
              index === turn.assistantIndex
                ? { role: "assistant", text: "" }
                : item,
            ),
      );
    else
      setMessages((items) => [
        ...items,
        { role: "user", text: sent },
        { role: "assistant", text: "" },
      ]);
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      const response = await fetch("/api/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          editionId: catalog.edition_id,
          message: sent,
          mode: "chat",
          threadId,
          topicCode: sendTopic || undefined,
          requestId: turn.requestId,
        }),
      });
      if (!response.ok) {
        const failure = await response.json();
        setPremiumRequired(response.status === 402);
        if (failure.code === "MATERIAL_CHANGED") setStale(true);
        throw new Error(
          typeof failure.error === "string"
            ? failure.error
            : "Yanıt şu anda yüklenemiyor. Yeniden deneyebilirsin.",
        );
      }
      if (!response.body)
        throw new Error("Yanıt ulaşmadı. Yeniden deneyebilirsin.");
      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = "",
        answer = "";
      let sources: TutorSource[] = [];
      let complete = false;
      const update = () =>
        setMessages((items) =>
          items.map((item, index) =>
            index === turn.assistantIndex
              ? { role: "assistant", text: answer, sources }
              : item,
          ),
        );
      const receive = (line: string) => {
        if (!line.trim()) return;
        const parsed = tutorEvent.safeParse(JSON.parse(line));
        if (!parsed.success)
          throw new Error("Yanıt okunamadı. Yeniden gönderebilirsin.");
        const value = parsed.data;
        if (value.type === "thread") {
          if (submittedThread !== value.threadId)
            draft.migrate(tutorDraftKey(draftScope, value.threadId, topic));
          submittedThread = value.threadId;
          setThreadId(value.threadId);
          rememberConversation(value.threadId, topic);
        }
        if (value.type === "error") throw new Error(value.error);
        if (value.type === "status") setPreparingLabel(value.text);
        if (value.type === "done") complete = true;
        if (value.type === "sources") {
          sources = value.sources;
          update();
        }
        if (value.type === "text") {
          answer += value.text;
          update();
        }
      };
      for (;;) {
        const chunk = await reader.read();
        pending += decoder.decode(chunk.value, { stream: !chunk.done });
        if (pending.length > 100000)
          throw new Error("Yanıt okunamadı. Yeniden gönderebilirsin.");
        const lines = pending.split("\n");
        pending = lines.pop() ?? "";
        for (const line of lines) receive(line);
        if (chunk.done) {
          receive(pending);
          break;
        }
      }
      if (!complete || !answer.trim())
        throw new Error("Yanıt kesildi. Aynı soruyu yeniden gönderebilirsin.");
      if (message.trim() === sent) {
        removeLocalDraft(currentDraftKey);
        draft.discard(tutorDraftKey(draftScope, submittedThread, topic));
      }
      pendingTurn.current = null;
    } catch (failure) {
      if (!controller.signal.aborted) setRetryAvailable(true);
      if (!controller.signal.aborted)
        setError(
          failure instanceof SyntaxError
            ? "Yanıt okunamadı. Aynı soruyu yeniden gönderebilirsin."
            : failure instanceof TypeError
              ? "Bağlantı kesildi. Aynı soruyu yeniden gönderebilirsin."
              : (failure as Error).message,
        );
    } finally {
      await reader?.cancel().catch(() => {});
      activeRequest.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <div className="r19-tutor">
      <aside className="r19-tutor-toolbar" aria-label="Sohbet araçları">
        <div className="r19-tutor-context">
          <TopicPicker
            catalog={catalog}
            value={topic}
            onChange={(value) => {
              if (!threadId)
                draft.migrate(tutorDraftKey(draftScope, undefined, value));
              setTopic(value);
              rememberConversation(threadId, value);
            }}
            disabled={changing || stale}
          />
          {topic && (
            <a className="text-link tutor-open-lesson" href={"/learn/" + topic}>
              Dersi aç <ArrowUpRight size={15} aria-hidden />
            </a>
          )}
        </div>
        <div className="r19-tutor-actions">
          <button
            className="button secondary"
            type="button"
            disabled={changing}
            onClick={resetConversation}
          >
            <Plus size={16} aria-hidden /> Yeni konuşma
          </button>
          <TutorHistory
            catalog={catalog}
            activeThread={threadId}
            disabled={changing}
            onSelect={reopenConversation}
            onRemove={(id) => {
              removeTutorDrafts(draftScope, id);
              if (threadId === id) resetConversation();
              setHistoryNotice("Konuşma silindi.");
            }}
          />
          <button
            ref={clearButton}
            className="button quiet r19-tutor-clear"
            type="button"
            disabled={changing}
            onClick={() => {
              setHistoryError("");
              historyDialog.current?.showModal();
            }}
          >
            <Trash2 size={16} aria-hidden /> Sohbet geçmişini temizle
          </button>
        </div>
      </aside>
      <dialog
        ref={historyDialog}
        className="r19-tutor-history-dialog"
        aria-labelledby="r19-tutor-history-title"
        aria-describedby="r19-tutor-history-detail"
        onClose={() =>
          requestAnimationFrame(() => clearButton.current?.focus())
        }
        onCancel={(event) => {
          if (clearRequest.current) event.preventDefault();
        }}
      >
        <h2 id="r19-tutor-history-title">Sohbet geçmişi silinsin mi?</h2>
        <p id="r19-tutor-history-detail">
          Bu hesaptaki Öğretmen konuşmaları silinecek. Bu işlem geri alınamaz.
        </p>
        {historyError && (
          <p className="alert danger" role="alert">
            {historyError}
          </p>
        )}
        <div className="r19-tutor-dialog-actions">
          <button
            type="button"
            className="button secondary"
            autoFocus
            disabled={clearing}
            onClick={() => historyDialog.current?.close()}
          >
            Vazgeç
          </button>
          <button
            type="button"
            className="button r19-tutor-confirm"
            disabled={clearing}
            onClick={() => void clearHistory()}
          >
            {clearing ? "Temizleniyor…" : "Geçmişi temizle"}
          </button>
        </div>
      </dialog>
      <div className="r19-tutor-session">
        {historyNotice && (
          <p className="r19-tutor-notice" role="status">
            {historyNotice}
          </p>
        )}
        <section
          ref={feedRef}
          tabIndex={0}
          onScroll={(event) => {
            const pane = event.currentTarget;
            followChatRef.current =
              pane.scrollHeight - pane.clientHeight - pane.scrollTop < 96;
          }}
          className="tutor-feed"
          aria-label="Öğretmenle konuşma"
          aria-busy={busy || loadingEarlier}
          data-empty={!messages.length || undefined}
        >
          {before !== null && (
            <div className="r19-tutor-earlier">
              <button
                type="button"
                className="button secondary"
                disabled={changing}
                onClick={() => void loadEarlier()}
              >
                {loadingEarlier
                  ? "Mesajlar yükleniyor…"
                  : "Önceki mesajları göster"}
              </button>
              {earlierError && (
                <p className="alert danger" role="alert">
                  {earlierError}
                </p>
              )}
            </div>
          )}
          {!messages.length && (
            <p className="r19-tutor-empty">Öğretmene bir soru sor.</p>
          )}
          {messages.map((item, index) => (
            <article key={index} className={`message ${item.role}`}>
              <p className="r19-tutor-speaker">
                {item.role === "user" ? "Sen" : "Öğretmen"}
              </p>
              <div className="r19-tutor-message-body">
                {item.text ? (
                  <Markdown>{item.text}</Markdown>
                ) : (
                  <p className="muted">
                    {busy ? preparingLabel : "Yanıt henüz ulaşmadı."}
                  </p>
                )}
                {item.role === "assistant" && !!item.sources?.length && (
                  <nav
                    className="r19-tutor-sources"
                    aria-label="İlgili dersler"
                  >
                    {item.sources.map((source) => (
                      <a
                        className="text-link"
                        key={source.href}
                        href={source.href}
                      >
                        {source.title} →
                      </a>
                    ))}
                  </nav>
                )}
              </div>
            </article>
          ))}
          <div ref={feedEndRef} aria-hidden="true" />
        </section>
        {retryAvailable && !stale && (
          <div className="r19-tutor-retry">
            <p className="muted">Son sorunun yanıtı tamamlanmadı.</p>
            <button
              type="button"
              className="button secondary"
              disabled={changing}
              onClick={() => {
                if (pendingTurn.current) void sendMessage(pendingTurn.current);
              }}
            >
              Yanıtı yeniden iste
            </button>
          </div>
        )}
        <form
          className="composer"
          aria-busy={busy}
          onSubmit={(event) => {
            event.preventDefault();
            void sendMessage();
          }}
        >
          <label className="field">
            <span className="sr-only">Soru</span>
            <textarea
              rows={2}
              placeholder="Sorunu yaz…"
              value={message}
              onChange={(event) =>
                draft.change(
                  event.target.value,
                  !patientIdentifierSignals(event.target.value).length,
                )
              }
              onKeyDown={submitOnEnter}
              required
              maxLength={6000}
              disabled={changing || stale}
            />
          </label>
          <DraftSyncNotice draft={draft} disabled={changing} />
          {signals.length > 0 && (
            <p className="alert danger" role="alert">
              Mesajında kişisel hasta bilgisi olabilir: {signals.join(", ")}.
              Anonim bir örnekle devam edebiliriz.
            </p>
          )}
          <div className="row composer-actions">
            <button
              className="button"
              disabled={
                changing || stale || !message.trim() || signals.length > 0
              }
            >
              Gönder <Send size={16} aria-hidden />
            </button>
          </div>
          {error && (
            <p className="alert danger feedback" role="alert">
              {error}
              {premiumRequired && (
                <a className="text-link" href="/premium">
                  {" "}
                  Planları incele →
                </a>
              )}
              {stale && (
                <>
                  {" "}
                  <a href="/tutor">Sayfayı yenile →</a>
                </>
              )}
            </p>
          )}
          <span className="sr-only" role="status">
            {busy ? preparingLabel : "Sorunu yazabilirsin"}
          </span>
        </form>
      </div>
    </div>
  );
}
