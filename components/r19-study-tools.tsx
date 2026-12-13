"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, NotebookPen, Volume2, X } from "lucide-react";
import {
  R19PersonalTools,
  type NoteAnchor,
  type PersonalControls,
} from "./r19-personal-tools";
import { post } from "@/lib/client-http";
import { listenForAudioFocus, takeAudioFocus } from "@/lib/audio-focus";
import { readingLabels } from "@/lib/r19/reading-labels";
import { R19WordCapture } from "./r19-word-capture";
import type { R19CatalogTopic } from "@/lib/r19/types";

export function R19StudyTools({
  editionId,
  topic,
  children,
  personalScope,
  noteAnchors,
  initialNoteSource,
}: {
  editionId: string;
  topic: R19CatalogTopic;
  children: React.ReactNode;
  personalScope: string;
  noteAnchors: NoteAnchor[];
  initialNoteSource?: string;
}) {
  const article = useRef<HTMLDivElement>(null);
  const personal = useRef<PersonalControls>(null);
  const selectionPanel = useRef<HTMLElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const pending = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const [selection, setSelection] = useState<{
    text: string;
    sourceId: string;
  } | null>(null);
  const [read, setRead] = useState(Boolean(topic.read_at));
  const [assessment, setAssessment] = useState(topic.self_assessment);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [audioUrl, setAudioUrl] = useState("");
  const [notice, setNotice] = useState<{
    message: string;
    error: boolean;
  } | null>(null);
  const [audioNotice, setAudioNotice] = useState("");
  const [wordSelection, setWordSelection] = useState<{
    text: string;
    sourceId: string;
  } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let sent = false;
    const opened = () => {
      if (sent || document.visibilityState !== "visible") return;
      sent = true;
      fetch("/api/r19/reading", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          editionId,
          topicCode: topic.code,
          event: "opened",
        }),
        signal: controller.signal,
      }).catch(() => {});
    };
    opened();
    document.addEventListener("visibilitychange", opened);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", opened);
    };
  }, [editionId, topic.code]);
  useEffect(() => {
    let panelPointer = false;
    let afterPointer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      if (panelPointer) return;
      const range = window.getSelection();
      const text = range?.toString().trim();
      if (
        !range ||
        !text ||
        !range.anchorNode ||
        !range.focusNode ||
        !article.current?.contains(range.anchorNode) ||
        !article.current.contains(range.focusNode)
      ) {
        setSelection(null);
        return;
      }
      const element =
        range.anchorNode instanceof Element
          ? range.anchorNode
          : range.anchorNode.parentElement;
      const end =
        range.focusNode instanceof Element
          ? range.focusNode
          : range.focusNode.parentElement;
      const source = element?.closest<HTMLElement>("[data-r19-source]");
      setSelection(
        source && source === end?.closest("[data-r19-source]")
          ? { text, sourceId: source.dataset.r19Source! }
          : null,
      );
    };
    const down = (event: PointerEvent) => {
      panelPointer =
        event.target instanceof Node &&
        !!selectionPanel.current?.contains(event.target);
    };
    const up = () => {
      if (!panelPointer) return;
      // A click on the helper may collapse the browser selection before the button runs.
      clearTimeout(afterPointer);
      afterPointer = setTimeout(() => {
        panelPointer = false;
        update();
      }, 0);
    };
    document.addEventListener("selectionchange", update);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    const playing = audio.current;
    return () => {
      clearTimeout(afterPointer);
      document.removeEventListener("selectionchange", update);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
      pending.current?.abort();
      playing?.pause();
    };
  }, []);
  async function save(
    event: "read" | "self_assessed",
    value?: R19CatalogTopic["self_assessment"],
  ) {
    setSaving(true);
    setNotice(null);
    try {
      await post("/api/r19/reading", {
        editionId,
        topicCode: topic.code,
        event,
        ...(event === "self_assessed" ? { selfAssessment: value } : {}),
      });
      if (event === "read") setRead(true);
      else setAssessment(value ?? null);
    } catch (error) {
      setNotice({ message: (error as Error).message, error: true });
    } finally {
      setSaving(false);
    }
  }
  const stopListening = useCallback(() => {
    generation.current++;
    pending.current?.abort();
    pending.current = null;
    const player = audio.current;
    player?.pause();
    player?.removeAttribute("src");
    player?.load();
    setAudioUrl("");
    setBusy(false);
  }, []);
  useEffect(
    () => listenForAudioFocus("selection", stopListening),
    [stopListening],
  );
  async function listen(locale: "de-DE" | "tr-TR") {
    if (!selection) return;
    if (selection.text.length > 1200) {
      setAudioNotice("Daha kısa bir cümle ya da paragraf seçebilirsin.");
      return;
    }
    takeAudioFocus("selection");
    stopListening();
    const turn = generation.current;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setAudioNotice("");
    try {
      const response = await fetch("/api/r19/audio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          editionId,
          topicCode: topic.code,
          ...selection,
          locale,
        }),
        signal: controller.signal,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Ses hazırlanamadı.");
      if (turn !== generation.current) return;
      setAudioUrl(result.audioUrl);
      const player = audio.current;
      if (!player) return;
      player.src = result.audioUrl;
      player.load();
      try {
        await player.play();
      } catch {
        setAudioNotice("Ses hazır. Oynatıcıdan başlatabilirsin.");
      }
    } catch (error) {
      if (!controller.signal.aborted && turn === generation.current)
        setAudioNotice((error as Error).message);
    } finally {
      if (turn === generation.current) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <>
      {wordSelection && (
        <R19WordCapture
          editionId={editionId}
          topicCode={topic.code}
          sourceId={wordSelection.sourceId}
          phrase={wordSelection.text}
          onClose={() => setWordSelection(null)}
          onSaved={() => {
            setWordSelection(null);
            setNotice({ message: "Kelime defterine eklendi.", error: false });
          }}
        />
      )}
      <R19PersonalTools
        editionId={editionId}
        topicCode={topic.code}
        scope={personalScope}
        anchors={noteAnchors}
        controlsRef={personal}
        initialNoteSource={initialNoteSource}
      />
      <aside
        ref={selectionPanel}
        className="r19-listening"
        aria-label="Seçili metin"
        hidden={!selection && !busy && !audioUrl && !audioNotice}
      >
        <div>
          <Volume2 size={18} aria-hidden />
          <span>Seçili metin</span>
        </div>
        {selection && (
          <>
            <p className="r19-selection">{selection.text}</p>
            <div className="row">
              <button
                className="button secondary"
                onClick={() => listen("de-DE")}
                disabled={busy}
              >
                Almanca dinle
              </button>
              <button
                className="button secondary"
                onClick={() => listen("tr-TR")}
                disabled={busy}
              >
                Türkçe dinle
              </button>
              <button
                type="button"
                className="button secondary"
                onClick={() => personal.current?.open(selection.sourceId)}
              >
                <NotebookPen size={16} aria-hidden /> Not ekle
              </button>
              <button
                type="button"
                className="button secondary"
                disabled={selection.text.length > 160}
                onClick={() => setWordSelection(selection)}
              >
                Kelime defterine ekle
              </button>
            </div>
          </>
        )}
        <button
          type="button"
          className="button quiet r19-listening-close"
          aria-label="Metin seçimini temizle"
          onClick={() => {
            stopListening();
            setSelection(null);
            setAudioNotice("");
            window.getSelection()?.removeAllRanges();
          }}
        >
          <X size={16} aria-hidden />
        </button>
        {busy && <p role="status">Ses hazırlanıyor…</p>}
        {(busy || audioUrl) && (
          <button
            type="button"
            className="button quiet"
            onClick={stopListening}
          >
            Sesi durdur
          </button>
        )}
        <audio
          ref={audio}
          controls
          hidden={!audioUrl}
          preload="none"
          className="audio-player"
          onPlay={() => takeAudioFocus("selection")}
        />
        {audioNotice && (
          <p role="status" className="muted">
            {audioNotice}
          </p>
        )}
      </aside>
      <div ref={article}>{children}</div>
      <section className="r19-reading-state" aria-label="Okuma kaydı">
        <div className="r19-read-control">
          <span>Okuma durumu</span>
          {read ? (
            <p className="r19-read-complete" role="status">
              <Check size={17} aria-hidden />
              Okundu
            </p>
          ) : (
            <button
              className="button secondary"
              type="button"
              disabled={saving}
              onClick={() => save("read")}
            >
              Okundu olarak işaretle
            </button>
          )}
        </div>
        <fieldset>
          <legend>Konu bilgim</legend>
          <div className="r19-reading-choices">
            {(Object.keys(readingLabels) as (keyof typeof readingLabels)[]).map(
              (value) => (
                <button
                  type="button"
                  className={`button secondary${assessment === value ? " selected" : ""}`}
                  aria-pressed={assessment === value}
                  key={value}
                  disabled={saving}
                  onClick={() => save("self_assessed", value)}
                >
                  {readingLabels[value]}
                </button>
              ),
            )}
          </div>
        </fieldset>
        {notice && (
          <p
            role={notice.error ? "alert" : "status"}
            className={notice.error ? "alert danger" : "muted"}
          >
            {notice.message}
          </p>
        )}
      </section>
    </>
  );
}
