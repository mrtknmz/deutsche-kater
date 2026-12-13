"use client";

import { useEffect, useRef, useState } from "react";
import { post } from "@/lib/client-http";
import { submitOnEnter } from "@/lib/forms";
import { Card } from "./ui";

export function Pronunciation({
  ready,
  provider,
}: {
  ready: boolean;
  provider?: "azure-speech" | "piper-local" | "edge-tts" | null;
}) {
  const [text, setText] = useState("");
  const [locale, setLocale] = useState<"de-DE" | "tr-TR">("de-DE");
  const [audioUrl, setAudioUrl] = useState("");
  const [preparedKey, setPreparedKey] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [browserReady, setBrowserReady] = useState(false);
  const [mode, setMode] = useState<"server" | "browser" | null>(null);
  const [playedLocale, setPlayedLocale] = useState<"de-DE" | "tr-TR">("de-DE");
  const audioRef = useRef<HTMLAudioElement | null>(null);

  async function playServerAudio(url: string) {
    const audio = audioRef.current;
    if (!audio) throw new Error("Ses oynatıcı hazırlanamadı.");

    audio.pause();
    audio.src = url;
    audio.currentTime = 0;
    audio.load();
    try {
      await audio.play();
    } catch {
      const mediaError = audio.error;
      if (mediaError) throw new Error("Sunucu sesi yüklenemedi.");
      // A prepared asset is still valid when a browser blocks autoplay. Keep
      // it in the native controls and tell the learner exactly what to do.
      throw new Error(
        "Ses hazır; tarayıcı otomatik oynatmayı engelledi. Oynatıcıdaki ▶ düğmesine dokun.",
      );
    }
  }

  useEffect(() => {
    if (!ready || !text.trim()) return;
    const key = `${locale}:${text.trim()}`;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setPreparing(true);
      setError("");
      try {
        const result = await post<{ audioUrl: string }>("/api/audio/tts", {
          text: text.trim(),
          locale,
        });
        if (!cancelled) {
          setAudioUrl(result.audioUrl);
          setPreparedKey(key);
        }
      } catch {
        if (!cancelled) setPreparedKey("");
      } finally {
        if (!cancelled) setPreparing(false);
      }
    }, 450);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [locale, ready, text]);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const synthesis = window.speechSynthesis;
    const refresh = () => setBrowserReady(true);
    refresh();
    synthesis.addEventListener("voiceschanged", refresh);
    return () => synthesis.removeEventListener("voiceschanged", refresh);
  }, []);

  function speakWithBrowser(value: string, language: "de-DE" | "tr-TR") {
    if (typeof window === "undefined" || !("speechSynthesis" in window))
      return Promise.reject(
        new Error("Bu tarayıcı cihaz sesini desteklemiyor."),
      );
    const synthesis = window.speechSynthesis;
    synthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(value);
    utterance.lang = language;
    const matchingVoice = synthesis
      .getVoices()
      .find((voice) =>
        voice.lang.toLowerCase().startsWith(language.toLowerCase()),
      );
    if (matchingVoice) utterance.voice = matchingVoice;
    return new Promise<void>((resolve, reject) => {
      utterance.onend = () => resolve();
      utterance.onerror = () => reject(new Error("Cihaz sesi başlatılamadı."));
      synthesis.speak(utterance);
    });
  }

  const canSpeak = ready || browserReady;

  return (
    <Card>
      <div className="eyebrow">PRONUNCIATION · TÜRKÇE ↔ ALMANCA</div>
      <h2>Bir cümleyi dinle</h2>
      <p className="muted">
        Almanca örneği veya kısa Türkçe anlamını yaz; seçtiğin dilde dinle.
      </p>
      <form
        className="stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!canSpeak || !text.trim()) return;
          setBusy(true);
          setError("");
          try {
            if (ready) {
              const key = `${locale}:${text.trim()}`;
              const result =
                preparedKey === key && audioUrl
                  ? { audioUrl }
                  : await post<{ audioUrl: string }>("/api/audio/tts", {
                      text: text.trim(),
                      locale,
                    });
              setAudioUrl(result.audioUrl);
              setPreparedKey(key);
              try {
                await playServerAudio(result.audioUrl);
              } catch (playError) {
                setError((playError as Error).message);
              }
              setPlayedLocale(locale);
              setMode("server");
            } else {
              await speakWithBrowser(text.trim(), locale);
              setMode("browser");
            }
          } catch (caught) {
            if (ready && browserReady) {
              try {
                await speakWithBrowser(text.trim(), locale);
                setMode("browser");
              } catch (fallbackError) {
                setError((fallbackError as Error).message);
              }
            } else {
              setError((caught as Error).message);
            }
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="field">
          <span>Dinlenecek metin</span>
          <textarea
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setPreparedKey("");
              setAudioUrl("");
              setPreparing(false);
            }}
            maxLength={600}
            minLength={1}
            required
            onKeyDown={submitOnEnter}
            disabled={!canSpeak || busy}
            placeholder="Örneğin: Ich freue mich auf unser Gespräch."
          />
        </label>
        <div className="row mobile-stack">
          <label className="field" style={{ flex: "1 1 220px" }}>
            <span>Dil profili</span>
            <select
              value={locale}
              onChange={(event) => {
                setLocale(event.target.value as "de-DE" | "tr-TR");
                setPreparedKey("");
                setAudioUrl("");
                setPreparing(false);
              }}
              disabled={!canSpeak || busy}
            >
              <option value="de-DE">Deutsch · de-DE</option>
              <option value="tr-TR">Türkçe · tr-TR</option>
            </select>
          </label>
          <button
            className="button"
            disabled={!canSpeak || busy || preparing || !text.trim()}
          >
            {busy
              ? "Ses hazırlanıyor ve oynatılıyor…"
              : preparing
                ? "Ses hazırlanıyor…"
                : ready
                  ? "Dinle"
                  : "Cihaz sesiyle dinle"}
          </button>
        </div>
        {!ready && browserReady && (
          <p className="alert">
            Ücretsiz cihaz sesi kullanılıyor. Bu, telaffuz yardımıdır; süreli
            Hören kaydı yerine geçmez.
          </p>
        )}
        {!canSpeak && (
          <p className="alert">
            Bu tarayıcı cihaz sesini desteklemiyor. Sunucu TTS sağlayıcısı
            etkinleştirildiğinde telaffuz yardımcısı kullanılabilir.
          </p>
        )}
        <audio
          ref={audioRef}
          className="audio-player"
          controls
          hidden={!audioUrl}
          preload="auto"
          src={audioUrl || undefined}
        >
          Tarayıcın ses oynatmayı desteklemiyor.
        </audio>
        <small>
          {mode === "browser"
            ? "Ses, işletim sisteminin yerel tarayıcı sesidir."
            : mode === "server"
              ? provider === "edge-tts"
                ? `Ses, doğrulanmış Edge‑TTS ${playedLocale === "de-DE" ? "Amala" : "Emel"} profiliyle sunucuda üretildi.`
                : "Ses, sunucu TTS sağlayıcısıyla üretildi."
              : "Ses, yapay zekâ tarafından üretilmiş bir telaffuz yardımcısıdır."}
        </small>
        {error && (
          <p className="alert danger" role="alert">
            {error}
          </p>
        )}
      </form>
    </Card>
  );
}
