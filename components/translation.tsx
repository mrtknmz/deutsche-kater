"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowDownUp, LoaderCircle, Square, Volume2, X } from "lucide-react";
import { submitOnEnter } from "@/lib/forms";
import { listenForAudioFocus, takeAudioFocus } from "@/lib/audio-focus";
import {
  translationAudioLimit,
  translationAudioMaxBytes,
  type TranslationLanguage,
} from "@/lib/translation-audio";

type Side = "source" | "target";
type Speech = { side: Side; phase: "loading" | "ready" | "playing" };
type SpeechClip = { text: string; language: TranslationLanguage; url: string };
const languageName = { de: "Almanca", tr: "Türkçe" };
const translationDelayMs = 350;
const translationKey = (language: TranslationLanguage, value: string) =>
  language + ":" + value.trim();

export function TranslationDialog() {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<TranslationLanguage>("tr");
  const [text, setText] = useState("");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [immediate, setImmediate] = useState<{
    key: string;
    revision: number;
  }>();
  const [speech, setSpeech] = useState<Speech | null>(null);
  const [speechError, setSpeechError] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const translationRequest = useRef<AbortController | null>(null);
  const pendingKey = useRef("");
  const completedKey = useRef("");
  const drafts = useRef<Partial<Record<TranslationLanguage, string>>>({});
  const audio = useRef<HTMLAudioElement>(null);
  const audioRequest = useRef<AbortController | null>(null);
  const clips = useRef<Partial<Record<Side, SpeechClip>>>({});
  const target = source === "tr" ? "de" : "tr";

  useEffect(() => {
    const value = text.trim();
    const key = translationKey(source, value);
    if (!open || !value || value.length > 2000 || completedKey.current === key)
      return;
    const controller = new AbortController();
    translationRequest.current = controller;
    const timer = window.setTimeout(
      async () => {
        pendingKey.current = key;
        setBusy(true);
        setError("");
        try {
          const response = await fetch("/api/translate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: value, source, target }),
            signal: controller.signal,
          });
          const body: { translatedText?: unknown; error?: unknown } =
            await response.json();
          if (
            !response.ok ||
            typeof body.translatedText !== "string" ||
            !body.translatedText.trim()
          )
            throw Error(
              typeof body.error === "string"
                ? body.error
                : "Çeviri hazırlanamadı.",
            );
          if (!controller.signal.aborted) {
            completedKey.current = key;
            setResult(body.translatedText);
          }
        } catch (failure) {
          if (!controller.signal.aborted)
            setError(
              failure instanceof Error
                ? failure.message
                : "Çeviri hazırlanamadı.",
            );
        } finally {
          if (!controller.signal.aborted) {
            pendingKey.current = "";
            setBusy(false);
          }
        }
      },
      immediate?.key === key ? 0 : translationDelayMs,
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      if (translationRequest.current === controller) {
        translationRequest.current = null;
        pendingKey.current = "";
      }
    };
  }, [open, text, source, target, immediate]);

  useEffect(
    () => () => {
      audioRequest.current?.abort();
      for (const clip of Object.values(clips.current))
        URL.revokeObjectURL(clip.url);
      clips.current = {};
    },
    [],
  );

  const stopAudio = useCallback(() => {
    audioRequest.current?.abort();
    audioRequest.current = null;
    if (audio.current) {
      audio.current.pause();
      audio.current.removeAttribute("src");
      audio.current.load();
    }
    setSpeech(null);
    setSpeechError("");
  }, []);
  useEffect(() => listenForAudioFocus("translation", stopAudio), [stopAudio]);

  function clearAudio() {
    stopAudio();
    for (const clip of Object.values(clips.current))
      URL.revokeObjectURL(clip.url);
    clips.current = {};
  }

  async function listen(
    side: Side,
    value: string,
    language: TranslationLanguage,
  ) {
    if (speech?.side === side && speech.phase === "ready" && audio.current) {
      try {
        takeAudioFocus("translation");
        const current = audioRequest.current;
        await audio.current.play();
        if (audioRequest.current === current)
          setSpeech({ side, phase: "playing" });
      } catch {
        setSpeechError("Ses başlatılamadı.");
      }
      return;
    }
    if (speech?.side === side) {
      stopAudio();
      return;
    }
    stopAudio();
    const excerpt = value.trim();
    if (!excerpt) return;
    if (excerpt.length > translationAudioLimit) {
      setSpeechError("Dinlemek için en fazla 1.200 karakter kullanabilirsin.");
      return;
    }
    takeAudioFocus("translation");
    const controller = new AbortController();
    audioRequest.current = controller;
    setSpeech({ side, phase: "loading" });
    try {
      let cached = clips.current[side];
      if (cached?.text !== excerpt || cached.language !== language) {
        const response = await fetch("/api/translate/audio", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: excerpt, language }),
          signal: controller.signal,
        });
        if (!response.ok) {
          const body = await response.json().catch(() => null);
          throw Error(
            typeof body?.error === "string" ? body.error : "Ses hazırlanamadı.",
          );
        }
        const clip = await response.blob();
        if (controller.signal.aborted || !audio.current) return;
        if (
          clip.type !== "audio/wav" ||
          clip.size <= 44 ||
          clip.size > translationAudioMaxBytes
        )
          throw Error("Ses dosyası okunamadı.");
        if (cached) URL.revokeObjectURL(cached.url);
        cached = { text: excerpt, language, url: URL.createObjectURL(clip) };
        clips.current[side] = cached;
      }
      if (controller.signal.aborted || !audio.current) return;
      audio.current.src = cached.url;
      try {
        await audio.current.play();
        if (!controller.signal.aborted) setSpeech({ side, phase: "playing" });
      } catch (playError) {
        if (
          !controller.signal.aborted &&
          playError instanceof DOMException &&
          playError.name === "NotAllowedError"
        )
          setSpeech({ side, phase: "ready" });
        else throw playError;
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        stopAudio();
        setSpeechError(
          failure instanceof Error ? failure.message : "Ses hazırlanamadı.",
        );
      }
    }
  }

  function speaker(side: Side, value: string, language: TranslationLanguage) {
    const phase = speech?.side === side ? speech.phase : null;
    const label =
      phase === "playing" || phase === "loading"
        ? side === "source"
          ? "Kaynak sesini durdur"
          : "Çeviri sesini durdur"
        : side === "source"
          ? "Kaynak metni dinle"
          : "Çeviriyi dinle";
    return (
      <button
        type="button"
        className="translate-sound"
        aria-label={label}
        title={label}
        disabled={!value.trim()}
        onClick={() => {
          void listen(side, value, language);
        }}
      >
        {phase === "loading" ? (
          <LoaderCircle size={17} className="translate-spinner" aria-hidden />
        ) : phase === "playing" ? (
          <Square size={15} aria-hidden />
        ) : (
          <Volume2 size={18} aria-hidden />
        )}
      </button>
    );
  }

  function resetResult() {
    translationRequest.current?.abort();
    completedKey.current = "";
    pendingKey.current = "";
    clearAudio();
    setResult("");
    setError("");
    setImmediate(undefined);
    setBusy(false);
  }

  function swapLanguages() {
    const current = text.trim();
    const translated =
      result && completedKey.current === translationKey(source, current)
        ? result
        : "";
    drafts.current[source] = text;
    const next = translated || drafts.current[target] || "";
    resetResult();
    setSource(target);
    setText(next);
    if (translated) {
      completedKey.current = translationKey(target, next);
      setResult(current);
    }
    field.current?.focus();
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!value) {
          translationRequest.current?.abort();
          clearAudio();
          setBusy(false);
        }
        setOpen(value);
      }}
    >
      <Dialog.Trigger asChild>
        <button
          className="translate-trigger"
          aria-label="Çeviriyi aç"
          title="Çeviri"
        >
          <span className="translate-mark" aria-hidden />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay translate-overlay" />
        <Dialog.Content
          className="dialog-content translate-popover"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            field.current?.focus();
          }}
        >
          <div className="translate-heading">
            <div className="translate-title-row">
              <Dialog.Title>Çeviri</Dialog.Title>
            </div>
            <Dialog.Close
              className="translate-close"
              aria-label="Çeviriyi kapat"
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            Türkçe ve Almanca arasında çeviri.
          </Dialog.Description>
          <div className="translate-languages">
            <div className="translate-language">
              <span className="sr-only">Kaynak dil:</span>
              <strong>{languageName[source]}</strong>
            </div>
            <button
              className="translate-swap"
              type="button"
              aria-label="Dilleri değiştir"
              onClick={swapLanguages}
            >
              <ArrowDownUp size={16} aria-hidden />
            </button>
            <div className="translate-language">
              <span className="sr-only">Hedef dil:</span>
              <strong>{languageName[target]}</strong>
            </div>
          </div>
          <form
            className="translate-form"
            onSubmit={(event) => {
              event.preventDefault();
              const value = text.trim();
              const key = translationKey(source, value);
              if (
                !value ||
                pendingKey.current === key ||
                completedKey.current === key
              )
                return;
              setImmediate((last) => ({
                key,
                revision: (last?.revision ?? 0) + 1,
              }));
            }}
          >
            <label className="sr-only" htmlFor="translate-source">
              {languageName[source]} metin
            </label>
            <textarea
              ref={field}
              id="translate-source"
              className="translate-input"
              value={text}
              lang={source}
              maxLength={2000}
              onKeyDown={submitOnEnter}
              onChange={(event) => {
                resetResult();
                setText(event.target.value);
              }}
            />
            <div className="translate-input-footer">
              {speaker("source", text, source)}
              <span className="translate-live-status" role="status">
                {busy ? "Çevriliyor…" : null}
              </span>
              <small>{text.length}/2000</small>
            </div>
          </form>
          <div
            className="translate-result"
            aria-live="polite"
            aria-busy={busy}
            lang={result && !error ? target : "tr"}
          >
            {error ? (
              <span role="alert">{error}</span>
            ) : (
              result || (
                <span className="translate-result-placeholder">Çeviri</span>
              )
            )}
          </div>
          <div className="translate-input-footer translate-result-footer">
            {speaker("target", result, target)}
            {speech?.phase === "loading" && (
              <span className="translate-live-status" role="status">
                Ses hazırlanıyor…
              </span>
            )}
            {speech?.phase === "ready" && (
              <span className="translate-live-status" role="status">
                Ses hazır
              </span>
            )}
          </div>
          {speechError && (
            <p className="translate-speech-error" role="alert">
              {speechError}
            </p>
          )}
          <audio ref={audio} hidden preload="none" onEnded={stopAudio} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
