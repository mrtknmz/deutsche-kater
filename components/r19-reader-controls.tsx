"use client";
import { deviceStudyEpoch } from "@/lib/local-drafts";
import * as Dialog from "@radix-ui/react-dialog";
import { Focus, Settings2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  defaultReaderPreferences,
  readerPreferences,
} from "@/lib/r19/personal-learning-types";
import {
  loadWorkspace,
  storeWorkspace,
  WorkspaceError,
} from "@/lib/workspace-client";
type Preferences = typeof defaultReaderPreferences;
export function R19ReaderControls({
  scope,
  offline = false,
}: {
  scope: string;
  offline?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null),
    settingsButton = useRef<HTMLButtonElement>(null),
    revision = useRef(0),
    ready = useRef(false),
    interacted = useRef(false);
  const [applied, setApplied] = useState<Preferences>(defaultReaderPreferences),
    [draft, setDraft] = useState<Preferences>(defaultReaderPreferences);
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const localKey = "dk:r19:reader:" + scope;
  useEffect(() => {
    const controller = new AbortController();
    const epoch = deviceStudyEpoch();
    void Promise.resolve().then(async () => {
      try {
        const raw = localStorage.getItem(localKey);
        if (raw) {
          const local = readerPreferences.parse(JSON.parse(raw));
          setApplied(local);
          setDraft(local);
        }
      } catch {}
      if (offline) {
        ready.current = true;
        return;
      }
      try {
        const saved = await loadWorkspace("reader", controller.signal);
        if (controller.signal.aborted || epoch !== deviceStudyEpoch()) return;
        revision.current = saved.revision;
        ready.current = true;
        if (saved.value && !interacted.current) {
          const value = readerPreferences.parse(saved.value);
          setApplied(value);
          setDraft(value);
          if (localStorage.getItem("dk:r19:offline-scope") === scope)
            localStorage.setItem(localKey, JSON.stringify(value));
        }
      } catch {
        if (!controller.signal.aborted) ready.current = false;
      }
    });
    return () => controller.abort();
  }, [localKey, offline, scope]);
  const view = open ? draft : applied;
  useEffect(() => {
    const lesson = root.current?.closest<HTMLElement>(".r19-lesson");
    if (!lesson) return;
    lesson.style.setProperty("--r19-reader-size", view.fontSize + "px");
    lesson.style.setProperty("--r19-reader-height", String(view.lineHeight));
    lesson.style.setProperty(
      "--r19-reader-width",
      view.width === "wide" ? "1000px" : "820px",
    );
    lesson.dataset.readerFocus = String(view.focus);
    document.documentElement.dataset.r19ReaderFocus = String(view.focus);
    return () => {
      delete document.documentElement.dataset.r19ReaderFocus;
    };
  }, [view]);
  async function save(value: Preferences) {
    const epoch = deviceStudyEpoch();
    setBusy(true);
    setError("");
    setApplied(value);
    setDraft(value);
    try {
      interacted.current = true;
      try {
        localStorage.setItem(localKey, JSON.stringify(value));
      } catch {}
      if (!offline) {
        if (!ready.current) {
          const current = await loadWorkspace("reader");
          if (epoch !== deviceStudyEpoch()) return;
          revision.current = current.revision;
          ready.current = true;
        }
        if (epoch !== deviceStudyEpoch()) return;
        const stored = await storeWorkspace("reader", value, revision.current);
        if (epoch !== deviceStudyEpoch()) return;
        revision.current = stored.revision;
      }
      setOpen(false);
    } catch (e) {
      if (epoch !== deviceStudyEpoch()) return;
      if (e instanceof WorkspaceError && e.status === 409) {
        const current = await loadWorkspace("reader").catch(() => null);
        if (epoch !== deviceStudyEpoch()) return;
        if (current) revision.current = current.revision;
        setError(
          "Görünüm başka bir cihazda değişti. Buradaki seçimini kaydetmek için yeniden Uygula'ya basabilirsin.",
        );
      } else {
        setApplied(value);
        setError(
          "Görünüm bu cihazda saklandı. Hesabına şu anda kaydedilemedi.",
        );
      }
    } finally {
      if (epoch === deviceStudyEpoch()) setBusy(false);
    }
  }
  return (
    <div className="reader-controls" ref={root}>
      <button
        ref={settingsButton}
        type="button"
        className="button quiet"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          interacted.current = true;
          setDraft(applied);
          setOpen(true);
          setError("");
        }}
      >
        <Settings2 size={16} aria-hidden />
        Okuma ayarları
      </button>
      <button
        type="button"
        className="button quiet"
        aria-pressed={applied.focus}
        disabled={busy}
        onClick={() => void save({ ...applied, focus: !applied.focus })}
      >
        <Focus size={16} aria-hidden />
        {applied.focus ? "Odaktan çık" : "Odak"}
      </button>
      {!open && error && (
        <p className="muted" role="status">
          {error}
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
            className="dialog-content reader-settings-dialog"
            onCloseAutoFocus={(event) => {
              const trigger = settingsButton.current;
              if (!trigger?.isConnected) return;
              event.preventDefault();
              trigger.focus({ preventScroll: true });
            }}
          >
            <div className="r19-tutor-history-heading">
              <Dialog.Title>Okuma ayarları</Dialog.Title>
              <Dialog.Close
                aria-label="Okuma ayarlarını kapat"
                className="translate-close"
                disabled={busy}
              >
                <X size={18} aria-hidden />
              </Dialog.Close>
            </div>
            <Dialog.Description className="sr-only">
              Yazının boyutunu ve okuma alanını ayarla.
            </Dialog.Description>
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                void save(draft);
              }}
            >
              <label className="field">
                <span>Yazı boyutu · {draft.fontSize} px</span>
                <input
                  type="range"
                  min={17}
                  max={28}
                  step={1}
                  value={draft.fontSize}
                  disabled={busy}
                  onChange={(e) =>
                    setDraft({ ...draft, fontSize: Number(e.target.value) })
                  }
                />
              </label>
              <label className="field">
                <span>Satır aralığı · {draft.lineHeight.toFixed(1)}</span>
                <input
                  type="range"
                  min={1.4}
                  max={2.2}
                  step={0.1}
                  value={draft.lineHeight}
                  disabled={busy}
                  onChange={(e) =>
                    setDraft({ ...draft, lineHeight: Number(e.target.value) })
                  }
                />
              </label>
              <label className="field">
                <span>Okuma sütunu</span>
                <select
                  value={draft.width}
                  disabled={busy}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      width: e.target.value as Preferences["width"],
                    })
                  }
                >
                  <option value="normal">Normal</option>
                  <option value="wide">Geniş</option>
                </select>
              </label>
              <label className="word-favorite">
                <input
                  type="checkbox"
                  checked={draft.focus}
                  disabled={busy}
                  onChange={(e) =>
                    setDraft({ ...draft, focus: e.target.checked })
                  }
                />
                Odak görünümü
              </label>
              <div className="row">
                <button className="button" disabled={busy}>
                  {busy ? "Kaydediliyor…" : "Uygula"}
                </button>
                <button
                  type="button"
                  className="button quiet"
                  disabled={busy}
                  onClick={() => setDraft(defaultReaderPreferences)}
                >
                  Varsayılana dön
                </button>
              </div>
              {error && (
                <p className="alert danger" role="alert">
                  {error}
                </p>
              )}
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
