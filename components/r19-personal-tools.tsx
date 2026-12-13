"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Bookmark, NotebookPen, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { z } from "zod";
import { draftKey, useDraftText } from "@/lib/local-drafts";
import {
  personalAnnotation,
  savePersonalAnnotation,
  type PersonalAnnotation,
} from "@/lib/r19/annotations";
import { patientIdentifierSignals } from "@/lib/validation/privacy";
import { DraftSyncNotice } from "./draft-sync-notice";

export type PersonalControls = { open: (sourceId: string) => void };
export type NoteAnchor = { id: string; label: string };

function NoteEditor({
  entry,
  scope,
  topicCode,
  sourceId,
  busy,
  onSave,
}: {
  entry?: PersonalAnnotation;
  scope: string;
  topicCode: string;
  sourceId: string;
  busy: boolean;
  onSave: (note: string) => Promise<boolean>;
}) {
  const draft = useDraftText(
    draftKey(scope, "note:" + topicCode + ":" + sourceId),
    entry?.note ?? "",
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const different = draft.value.trim() !== (entry?.note ?? "");
  const signals = patientIdentifierSignals(draft.value);
  return (
    <form
      className="r19-note-editor"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || signals.length || !different) return;
        if (!draft.value.trim() && entry?.note) {
          setConfirmDelete(true);
          return;
        }
        if (await onSave(draft.value)) draft.clearSaved();
      }}
    >
      <label className="field">
        <span>Notun</span>
        <textarea
          rows={7}
          value={draft.value}
          maxLength={8000}
          disabled={busy}
          onChange={(event) => {
            draft.change(
              event.target.value,
              !patientIdentifierSignals(event.target.value).length,
            );
            setConfirmDelete(false);
          }}
          placeholder="Kendi cümlelerinle…"
        />
      </label>
      {signals.length > 0 && (
        <p className="alert danger" role="alert">
          Kişisel hasta bilgisi yerine anonim bir örnek kullanabilirsin.
        </p>
      )}
      <DraftSyncNotice draft={draft} disabled={busy} />
      {different && !!entry?.note && (
        <details className="r19-note-saved-version">
          <summary>Kaydedilmiş not</summary>
          <p className="preserve-lines">{entry.note}</p>
        </details>
      )}
      {confirmDelete ? (
        <div className="r19-note-delete">
          <p>Bu not silinsin mi? Yer imi varsa korunur.</p>
          <div className="row">
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => setConfirmDelete(false)}
            >
              Vazgeç
            </button>
            <button
              type="button"
              className="button r19-tutor-confirm"
              disabled={busy}
              onClick={async () => {
                if (await onSave("")) {
                  draft.reset("");
                  setConfirmDelete(false);
                }
              }}
            >
              Notu sil
            </button>
          </div>
        </div>
      ) : (
        <div className="r19-note-actions">
          <button
            className="button"
            disabled={busy || !different || signals.length > 0}
          >
            {busy ? "Kaydediliyor…" : "Kaydet"}
          </button>
          {draft.hasDraft && different && (
            <button
              type="button"
              className="button quiet"
              disabled={busy}
              onClick={() => draft.discard()}
            >
              Değişiklikten vazgeç
            </button>
          )}
          {!!entry?.note && (
            <button
              type="button"
              className="button quiet"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
            >
              Notu sil
            </button>
          )}
        </div>
      )}
    </form>
  );
}

export function R19PersonalTools({
  editionId,
  topicCode,
  scope,
  anchors,
  controlsRef,
  initialNoteSource,
}: {
  editionId: string;
  topicCode: string;
  scope: string;
  anchors: NoteAnchor[];
  controlsRef?: Ref<PersonalControls>;
  initialNoteSource?: string;
}) {
  const [entries, setEntries] = useState<PersonalAnnotation[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(initialNoteSource !== undefined);
  const [open, setOpen] = useState(initialNoteSource !== undefined);
  const [sourceId, setSourceId] = useState(initialNoteSource ?? "");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const request = useRef<AbortController | null>(null);
  const saveRequest = useRef<AbortController | null>(null);
  const noteButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const lessonMark =
    entries.find((entry) => entry.sourceId === "")?.bookmarked ?? false;
  const active = entries.find((entry) => entry.sourceId === sourceId);
  const noteCount = entries.filter((entry) => entry.note).length;
  const load = useCallback(
    async (signal: AbortSignal) => {
      const response = await fetch("/api/r19/annotations?topic=" + topicCode, {
        signal,
        cache: "no-store",
      });
      if (!response.ok)
        throw Error("Notların yüklenemedi. Yeniden deneyebilirsin.");
      return z.array(personalAnnotation).parse(await response.json());
    },
    [topicCode],
  );
  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    void load(controller.signal).then(
      (values) => {
        if (!controller.signal.aborted && request.current === controller) {
          setEntries(values);
          setLoaded(true);
          setLoading(false);
        }
      },
      () => {
        if (!controller.signal.aborted && request.current === controller) {
          setError("Notların yüklenemedi. Yeniden deneyebilirsin.");
          setLoading(false);
        }
      },
    );
    return () => {
      controller.abort();
      request.current?.abort();
      saveRequest.current?.abort();
    };
  }, [load]);
  async function refresh() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const values = await load(controller.signal);
      if (!controller.signal.aborted) {
        setEntries(values);
        setLoaded(true);
      }
    } catch {
      if (!controller.signal.aborted)
        setError("Notların yüklenemedi. Yeniden deneyebilirsin.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }
  function show(anchor: string) {
    returnFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setSourceId(anchors.some((a) => a.id === anchor) ? anchor : "");
    setOpen(true);
    void refresh();
  }
  useImperativeHandle(controlsRef, () => ({ open: show }));
  async function save(
    anchor: string,
    patch: { note?: string; bookmarked?: boolean },
  ) {
    if (saveRequest.current || !loaded) return false;
    const current = entries.find((entry) => entry.sourceId === anchor);
    const controller = new AbortController();
    saveRequest.current = controller;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await savePersonalAnnotation(
        {
          editionId,
          topicCode,
          sourceId: anchor,
          expectedRevision: current?.revision ?? 0,
          ...patch,
        },
        controller.signal,
      );
      if (controller.signal.aborted) return false;
      setEntries((values) => [
        ...values.filter((entry) => entry.sourceId !== anchor),
        ...(saved ? [saved] : []),
      ]);
      setNotice(
        patch.note !== undefined
          ? patch.note.trim()
            ? "Notun kaydedildi."
            : "Notun silindi."
          : patch.bookmarked
            ? "Yer imi eklendi."
            : "Yer imi kaldırıldı.",
      );
      return true;
    } catch (failure) {
      if (!controller.signal.aborted)
        setError(
          failure instanceof TypeError
            ? "Bağlantı kesildi. Notun burada duruyor; yeniden deneyebilirsin."
            : (failure as Error).message,
        );
      return false;
    } finally {
      if (saveRequest.current === controller) {
        saveRequest.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <>
      <div className="r19-personal-toolbar" aria-label="Kişisel ders araçları">
        <button
          type="button"
          className="button quiet"
          aria-pressed={lessonMark}
          disabled={!loaded || busy}
          onClick={() => void save("", { bookmarked: !lessonMark })}
        >
          <Bookmark
            size={16}
            fill={lessonMark ? "currentColor" : "none"}
            aria-hidden
          />{" "}
          {lessonMark ? "Yer iminde" : "Yer imi"}
        </button>
        <button
          ref={noteButton}
          type="button"
          className="button quiet"
          onClick={() =>
            show(entries.find((entry) => entry.note)?.sourceId ?? "")
          }
        >
          <NotebookPen size={16} aria-hidden /> Notlar
          {noteCount ? ` · ${noteCount}` : ""}
        </button>
        <a className="text-link" href="/notes">
          Notlarım
        </a>
      </div>
      {!open && error && (
        <p className="muted" role="alert">
          {error}{" "}
          <button
            type="button"
            className="text-link"
            onClick={() => void refresh()}
          >
            Yenile
          </button>
        </p>
      )}
      {!open && notice && (
        <p className="r19-personal-notice" role="status">
          {notice}
        </p>
      )}
      <Dialog.Root
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content
            className="dialog-content r19-note-dialog"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              (returnFocus.current?.isConnected
                ? returnFocus.current
                : noteButton.current
              )?.focus({ preventScroll: true });
            }}
            onEscapeKeyDown={(event) => {
              if (busy) event.preventDefault();
            }}
            onPointerDownOutside={(event) => {
              if (busy) event.preventDefault();
            }}
          >
            <div className="r19-tutor-history-heading">
              <Dialog.Title>Kişisel notun</Dialog.Title>
              <Dialog.Close
                className="translate-close"
                aria-label="Notu kapat"
                disabled={busy}
              >
                <X size={18} aria-hidden />
              </Dialog.Close>
            </div>
            <Dialog.Description className="sr-only">
              Bu derse veya seçtiğin bölüme kendi notunu ekle.
            </Dialog.Description>
            <label className="field">
              <span>İlgili bölüm</span>
              <select
                value={sourceId}
                disabled={busy || loading}
                onChange={(event) => {
                  setSourceId(event.target.value);
                  setError("");
                  setNotice("");
                }}
              >
                <option value="">Dersin tamamı</option>
                {anchors.map((anchor) => (
                  <option value={anchor.id} key={anchor.id}>
                    {anchor.label}
                    {entries.some(
                      (entry) => entry.sourceId === anchor.id && entry.note,
                    )
                      ? " (not)"
                      : ""}
                  </option>
                ))}
              </select>
            </label>
            {loading ? (
              <p role="status" className="muted">
                Notların yükleniyor…
              </p>
            ) : loaded ? (
              <>
                <button
                  type="button"
                  className="button quiet r19-note-bookmark"
                  aria-pressed={active?.bookmarked ?? false}
                  disabled={busy}
                  onClick={() =>
                    void save(sourceId, { bookmarked: !active?.bookmarked })
                  }
                >
                  <Bookmark
                    size={16}
                    fill={active?.bookmarked ? "currentColor" : "none"}
                    aria-hidden
                  />{" "}
                  {active?.bookmarked
                    ? "Yer iminden kaldır"
                    : "Bu bölüme yer imi ekle"}
                </button>
                <NoteEditor
                  key={sourceId}
                  entry={active}
                  scope={scope}
                  topicCode={topicCode}
                  sourceId={sourceId}
                  busy={busy}
                  onSave={(note) => save(sourceId, { note })}
                />
              </>
            ) : null}
            {error && (
              <p className="alert danger" role="alert">
                {error}{" "}
                <button
                  type="button"
                  className="text-link"
                  disabled={busy || loading}
                  onClick={() => void refresh()}
                >
                  Güncel notu yükle
                </button>
              </p>
            )}
            <p
              className={notice ? "r19-personal-notice" : "sr-only"}
              role="status"
            >
              {notice}
            </p>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
