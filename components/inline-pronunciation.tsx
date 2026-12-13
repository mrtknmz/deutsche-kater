"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Volume2, VolumeX } from "lucide-react";

export function InlinePronunciation({ text }: { text: string }) {
  const [speaking, setSpeaking] = useState(false);
  const mounted = useRef(true);
  const supported = useSyncExternalStore(
    () => () => undefined,
    () => "speechSynthesis" in window && "SpeechSynthesisUtterance" in window,
    () => false,
  );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.speechSynthesis?.cancel();
    };
  }, []);

  function speak() {
    if (!supported || !text.trim()) return;
    const synthesis = window.speechSynthesis;
    synthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "de-DE";
    utterance.rate = 0.95;
    const germanVoice = synthesis
      .getVoices()
      .find((voice) => voice.lang.toLowerCase().startsWith("de"));
    if (germanVoice) utterance.voice = germanVoice;
    utterance.onstart = () => mounted.current && setSpeaking(true);
    utterance.onend = () => mounted.current && setSpeaking(false);
    utterance.onerror = () => mounted.current && setSpeaking(false);
    setSpeaking(true);
    synthesis.speak(utterance);
  }

  const unavailable = supported === false;
  const label = `Almanca telaffuzu dinle: ${text}`;
  return (
    <span className="inline-pronunciation">
      <button
        type="button"
        className="inline-speaker"
        aria-label={label}
        title={unavailable ? "Bu tarayıcı cihaz sesini desteklemiyor." : label}
        disabled={unavailable}
        onClick={speak}
      >
        {unavailable ? (
          <VolumeX size={15} aria-hidden="true" />
        ) : (
          <Volume2 size={15} aria-hidden="true" />
        )}
      </button>
      {unavailable && (
        <span className="inline-speaker-status">
          Tarayıcı cihaz sesini desteklemiyor.
        </span>
      )}
      {speaking && <span className="sr-only">Ses oynatılıyor.</span>}
    </span>
  );
}
