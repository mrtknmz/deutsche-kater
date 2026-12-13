"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { ArrowRight, History, Search, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import {
  tutorConversationSchema,
  tutorHistoryPageSchema,
  type TutorConversation,
  type TutorHistoryPage,
} from "@/lib/r19/tutor";
import type { R19Catalog } from "@/lib/r19/types";
import { TopicPicker } from "./topic-picker";

async function historyJson<T>(
  query: string,
  schema: z.ZodType<T>,
  signal: AbortSignal,
) {
  const result = await fetch("/api/tutor/history?" + query, {
    signal,
    cache: "no-store",
  });
  if (!result.ok)
    throw new Error(
      result.status === 404
        ? "Bu konuşma bulunamadı."
        : "Sohbet geçmişi yüklenemedi.",
    );
  return schema.parse(await result.json());
}

export function loadTutorConversation(
  threadId: string,
  signal: AbortSignal,
  before?: number,
) {
  const q = new URLSearchParams({ thread: threadId });
  if (before !== undefined) q.set("before", String(before));
  return historyJson(q.toString(), tutorConversationSchema, signal);
}

const dateFormat = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "medium",
  timeZone: "Europe/Istanbul",
});

export function TutorHistory({
  catalog,
  activeThread,
  disabled,
  onSelect,
  onRemove,
}: {
  catalog: R19Catalog;
  activeThread?: string;
  disabled: boolean;
  onRemove: (threadId: string) => void;
  onSelect: (conversation: TutorConversation, topic?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState(""),
    [term, setTerm] = useState("");
  const [removing, setRemoving] = useState(""),
    [confirm, setConfirm] = useState("");
  const [topic, setTopic] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<{
    key: string;
    data?: TutorHistoryPage;
  } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [opening, setOpening] = useState("");
  const [openError, setOpenError] = useState("");
  const selection = useRef<AbortController | null>(null);
  const parameters = new URLSearchParams({ page: String(page) });
  if (topic) parameters.set("topic", topic);
  if (term) parameters.set("q", term);
  const query = parameters.toString();
  const changing = !!opening || !!removing;
  useEffect(() => {
    const timer = setTimeout(() => {
      setTerm(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);
  const key = `${query}:${refresh}`;
  const loaded = result?.key === key;
  const entries = loaded ? result.data?.entries : undefined;
  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    void historyJson(query, tutorHistoryPageSchema, request.signal).then(
      (data) => {
        if (!request.signal.aborted) setResult({ key, data });
      },
      () => {
        if (!request.signal.aborted) setResult({ key });
      },
    );
    return () => request.abort();
  }, [open, query, key]);
  useEffect(() => () => selection.current?.abort(), []);

  function changeOpen(next: boolean) {
    if (removing) return;
    if (next) {
      setResult(null);
    } else {
      selection.current?.abort();
      selection.current = null;
      setOpening("");
    }
    setOpenError("");
    setOpen(next);
  }

  async function openThread(id: string) {
    if (selection.current || removing) return;
    const request = new AbortController();
    selection.current = request;
    setOpening(id);
    setOpenError("");
    try {
      const conversation = await loadTutorConversation(id, request.signal);
      if (request.signal.aborted || conversation.threadId !== id) return;
      onSelect(conversation, topic || undefined);
      changeOpen(false);
    } catch (error) {
      if (!request.signal.aborted)
        setOpenError(
          error instanceof Error && error.message === "Bu konuşma bulunamadı."
            ? error.message
            : "Konuşma açılamadı. Yeniden deneyebilirsin.",
        );
    } finally {
      if (selection.current === request) {
        selection.current = null;
        setOpening("");
      }
    }
  }

  async function removeThread(id: string) {
    if (changing) return;
    setRemoving(id);
    setOpenError("");
    try {
      const response = await fetch("/api/tutor/history", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          editionId: catalog.edition_id,
          threadId: id,
          confirm: true,
        }),
      });
      const value = await response.json();
      if (!response.ok || !value.cleared)
        throw Error(value.error ?? "Konuşma silinemedi.");
      onRemove(id);
      setConfirm("");
      setRefresh((n) => n + 1);
    } catch (e) {
      setOpenError((e as Error).message);
    } finally {
      setRemoving("");
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Trigger
        type="button"
        className="button secondary"
        aria-label="Sohbet geçmişi"
        disabled={disabled}
      >
        <History size={16} aria-hidden /> Geçmiş
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-content r19-tutor-history-panel">
          <div className="r19-tutor-history-heading">
            <Dialog.Title>Sohbet geçmişi</Dialog.Title>
            <Dialog.Close
              disabled={!!removing}
              className="translate-close"
              aria-label="Geçmişi kapat"
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            Önceki konuşmalarını konuya veya metne göre bulabilirsin.
          </Dialog.Description>
          <label className="field tutor-history-search">
            <span className="sr-only">Konuşmalarda ara</span>
            <span>
              <Search size={16} aria-hidden />
              <input
                type="search"
                maxLength={100}
                placeholder="Konuşmalarda ara"
                value={search}
                disabled={changing}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setOpenError("");
                }}
              />
            </span>
          </label>
          <TopicPicker
            catalog={catalog}
            value={topic}
            disabled={changing}
            onChange={(value) => {
              setPage(1);
              setTopic(value);
              setOpenError("");
            }}
          />
          <p
            className={
              !loaded || entries?.length === 0
                ? "muted r19-tutor-history-status"
                : "sr-only"
            }
            role="status"
          >
            {!loaded
              ? "Konuşmalar yükleniyor…"
              : entries?.length === 0
                ? term
                  ? "Bu aramayla eşleşen konuşma yok."
                  : topic
                    ? "Bu konuda konuşma yok."
                    : "Henüz kayıtlı konuşma yok."
                : ""}
          </p>
          {loaded && !entries && (
            <div className="r19-tutor-history-status">
              <p role="alert">Sohbet geçmişi yüklenemedi.</p>
              <button
                type="button"
                className="button secondary"
                onClick={() => setRefresh((value) => value + 1)}
              >
                Yeniden dene
              </button>
            </div>
          )}
          {openError && (
            <p className="alert danger" role="alert">
              {openError}
            </p>
          )}
          {!!entries?.length && (
            <ul
              className="r19-tutor-history-list"
              aria-label="Kayıtlı konuşmalar"
              aria-busy={changing}
            >
              {entries.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    disabled={changing}
                    aria-current={activeThread === entry.id || undefined}
                    onClick={() => void openThread(entry.id)}
                  >
                    <span>
                      <strong>
                        {catalog.topics.find(
                          (item) => item.code === entry.topicCode,
                        )?.title ?? "Genel konuşma"}
                      </strong>
                      {entry.preview && <small>{entry.preview}</small>}
                      <time dateTime={entry.updatedAt}>
                        {dateFormat.format(new Date(entry.updatedAt))}
                      </time>
                    </span>
                    <ArrowRight size={17} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="tutor-history-remove button quiet"
                    disabled={changing}
                    aria-label={
                      (catalog.topics.find((t) => t.code === entry.topicCode)
                        ?.title ?? "Genel konuşma") + " konuşmasını sil"
                    }
                    onClick={() => {
                      setConfirm(entry.id);
                      setOpenError("");
                    }}
                  >
                    <Trash2 size={16} aria-hidden />
                  </button>
                  {confirm === entry.id && (
                    <div className="tutor-history-confirm">
                      <p>Bu konuşma silinsin mi?</p>
                      <div className="row">
                        <button
                          type="button"
                          className="button secondary"
                          disabled={changing}
                          onClick={() => setConfirm("")}
                        >
                          Vazgeç
                        </button>
                        <button
                          type="button"
                          className="button"
                          disabled={changing}
                          onClick={() => void removeThread(entry.id)}
                        >
                          {removing ? "Siliniyor…" : "Konuşmayı sil"}
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {(page > 1 || (loaded && result.data?.hasMore)) && (
            <nav aria-label="Konuşma sayfaları" className="practice-pagination">
              <button
                type="button"
                className="button quiet"
                disabled={!loaded || changing || page === 1}
                onClick={() => setPage(page - 1)}
              >
                Önceki
              </button>
              <span>{page}. sayfa</span>
              <button
                type="button"
                className="button quiet"
                disabled={!loaded || changing || !result?.data?.hasMore}
                onClick={() => setPage(page + 1)}
              >
                Sonraki
              </button>
            </nav>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
