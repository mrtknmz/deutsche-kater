"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { LoaderCircle, Pause, Volume2 } from "lucide-react";
import { listenForAudioFocus, takeAudioFocus } from "@/lib/audio-focus";
import { vocabularyIssueMessage } from "@/lib/wortliste/types";
import {
  translationAudioMaxBytes,
  translationAudioLimit,
} from "@/lib/translation-audio";

type Side = "word" | "example";
export function WortlisteSpeech({
  word,
  example,
  onBusyChange,
  disabled = false,
}: {
  word: string;
  example: string;
  onBusyChange: (busy: boolean) => void;
  disabled?: boolean;
}) {
  const [state, setState] = useState<{
    side: Side;
    phase: "loading" | "playing" | "ready";
  } | null>(null);
  const [error, setError] = useState("");
  const audio = useRef<HTMLAudioElement>(null),
    request = useRef<AbortController | null>(null);
  const clips = useRef<Partial<Record<Side, string>>>({});
  const stop = useCallback(() => {
    request.current?.abort();
    request.current = null;
    audio.current?.pause();
    setState(null);
    setError("");
    onBusyChange(false);
  }, [onBusyChange]);
  useEffect(() => listenForAudioFocus("vocabulary", stop), [stop]);
  useEffect(() => {
    const player = audio.current;
    const cache = clips.current;
    return () => {
      request.current?.abort();
      player?.pause();
      for (const url of Object.values(cache)) URL.revokeObjectURL(url);
      onBusyChange(false);
    };
  }, [onBusyChange]);

  async function listen(side: Side) {
    if (state?.side === side && state.phase === "playing") {
      stop();
      return;
    }
    stop();
    takeAudioFocus("vocabulary");
    const text = side === "word" ? word : example;
    if (!text.trim() || text.length > translationAudioLimit) {
      setError(
        "Bu parça ses için uzun. Daha kısa bir örnekle devam edebilirsin.",
      );
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setState({ side, phase: "loading" });
    onBusyChange(true);
    try {
      let url = clips.current[side];
      if (!url) {
        const response = await fetch("/api/translate/audio", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text, language: "de" }),
          signal: controller.signal,
        });
        if (!response.ok) {
          const data = await response.json().catch(() => null);
          throw Error(
            typeof data?.error === "string"
              ? data.error
              : "Ses hazırlanamadı. Yeniden deneyebilirsin.",
          );
        }
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        if (
          blob.type !== "audio/wav" ||
          blob.size <= 44 ||
          blob.size > translationAudioMaxBytes
        )
          throw Error("Ses dosyası okunamadı. Yeniden deneyebilirsin.");
        url = URL.createObjectURL(blob);
        clips.current[side] = url;
      }
      if (controller.signal.aborted || !audio.current) return;
      audio.current.src = url;
      try {
        await audio.current.play();
        if (!controller.signal.aborted) setState({ side, phase: "playing" });
      } catch (playError) {
        if (
          !controller.signal.aborted &&
          playError instanceof DOMException &&
          playError.name === "NotAllowedError"
        ) {
          setState({ side, phase: "ready" });
          onBusyChange(false);
          setError("Ses hazır. Dinlemek için düğmeye yeniden dokunabilirsin.");
        } else throw playError;
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        const broken = clips.current[side];
        if (broken) {
          URL.revokeObjectURL(broken);
          delete clips.current[side];
        }
        setState(null);
        onBusyChange(false);
        setError(
          vocabularyIssueMessage(
            failure,
            "Ses oynatılamadı. Yeniden deneyebilirsin.",
          ),
        );
      }
    }
  }

  return (
    <div className="vocabulary-speech">
      <div className="vocabulary-speech-buttons">
        {(["word", "example"] as const).map((side) => {
          const active = state?.side === side,
            loading = active && state.phase === "loading",
            playing = active && state.phase === "playing";
          const label = side === "word" ? "Kelimeyi dinle" : "Cümleyi dinle";
          return (
            <button
              key={side}
              type="button"
              className="button secondary"
              data-speech-kind={side}
              aria-label={
                playing
                  ? side === "word"
                    ? "Kelime sesini durdur"
                    : "Cümle sesini durdur"
                  : label
              }
              aria-pressed={playing}
              aria-busy={loading}
              disabled={loading || disabled}
              onClick={() => void listen(side)}
            >
              {loading ? (
                <LoaderCircle className="spin" size={16} aria-hidden="true" />
              ) : playing ? (
                <Pause size={16} aria-hidden="true" />
              ) : (
                <Volume2 size={16} aria-hidden="true" />
              )}
              {loading ? "Ses hazırlanıyor…" : playing ? "Durdur" : label}
            </button>
          );
        })}
      </div>
      {error && (
        <p className="vocabulary-note" role="alert">
          {error}
        </p>
      )}
      <audio
        ref={audio}
        className="vocabulary-audio"
        preload="metadata"
        aria-hidden="true"
        onEnded={() => {
          setState(null);
          onBusyChange(false);
        }}
        onError={() => {
          if (request.current && !request.current.signal.aborted) {
            const broken = state?.side && clips.current[state.side];
            if (broken && state) {
              URL.revokeObjectURL(broken);
              delete clips.current[state.side];
            }
            setState(null);
            onBusyChange(false);
            setError("Ses oynatılamadı. Yeniden deneyebilirsin.");
          }
        }}
      />
    </div>
  );
}
