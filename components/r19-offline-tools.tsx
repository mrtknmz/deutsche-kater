"use client";
import { Download, WifiOff } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import Link from "@/components/study-link";
import {
  offlineLessonVersion,
  saveOfflineLesson,
  watchOfflineCopies,
} from "@/lib/offline-study";
export function R19OfflineTools({
  topicCode,
  scope,
  audioReady,
  planId,
  recordingId,
}: {
  topicCode: string;
  scope: string;
  audioReady: boolean;
  planId: string;
  recordingId?: string;
}) {
  const [busy, setBusy] = useState(false),
    [copy, setCopy] =
      useState<Awaited<ReturnType<typeof offlineLessonVersion>>>(null),
    [message, setMessage] = useState(""),
    [audio, setAudio] = useState(false),
    [open, setOpen] = useState(false);
  const request = useRef<AbortController | null>(null);
  const formId = useId();
  const outdated =
    copy &&
    (copy.planId !== planId ||
      (copy.hasAudio && copy.recordingId !== recordingId));
  useEffect(() => {
    let cancelled = false;
    let revision = 0;
    const refresh = () => {
      const id = ++revision;
      void offlineLessonVersion(scope, topicCode)
        .then((version) => {
          if (cancelled || revision !== id) return;
          setCopy(version);
          if (!version)
            setMessage((text) =>
              text.endsWith("bu cihazda saklandı.") ? "" : text,
            );
        })
        .catch(() => {});
    };
    refresh();
    const unwatch = watchOfflineCopies(refresh);
    return () => {
      cancelled = true;
      unwatch();
      request.current?.abort();
    };
  }, [scope, topicCode]);
  return (
    <div className="offline-tools">
      <button
        type="button"
        className="button quiet"
        aria-expanded={open}
        aria-controls={open ? formId : undefined}
        disabled={busy}
        onClick={() => {
          if (!open) setAudio(audioReady && !!copy?.hasAudio);
          setOpen(!open);
        }}
      >
        <Download size={16} aria-hidden />
        {outdated
          ? "Kopyayı güncelle"
          : copy
            ? "Cihazdaki kopya"
            : "Çevrimdışı kaydet"}
      </button>
      <Link className="text-link" href="/offline">
        <WifiOff size={14} aria-hidden /> Kayıtlı dersler
      </Link>
      {open && (
        <form
          id={formId}
          className="offline-save-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setMessage("");
            const controller = new AbortController();
            request.current = controller;
            try {
              const item = await saveOfflineLesson(
                topicCode,
                audio,
                scope,
                controller.signal,
              );
              setCopy({
                planId: item.planId,
                recordingId: item.recordingId,
                hasAudio: !!item.hasAudio,
              });
              setMessage(
                item.hasAudio
                  ? "Ders ve sesi bu cihazda saklandı."
                  : "Ders bu cihazda saklandı.",
              );
              setOpen(false);
            } catch (e) {
              if (!controller.signal.aborted) setMessage((e as Error).message);
            } finally {
              setBusy(false);
              request.current = null;
            }
          }}
        >
          <p>Metnin tamamı ve tablolar bu cihazda saklanır.</p>
          {outdated && (
            <p>Ders güncellendi. Cihazındaki kopya hâlâ açılabilir.</p>
          )}
          {audioReady && (
            <label className="word-favorite">
              <input
                type="checkbox"
                disabled={busy}
                checked={audio}
                onChange={(e) => setAudio(e.target.checked)}
              />
              Hazır sesi de kaydet
            </label>
          )}
          <div className="row">
            <button className="button secondary" disabled={busy}>
              {busy ? "Kaydediliyor…" : copy ? "Kopyayı güncelle" : "Kaydet"}
            </button>
            <button
              type="button"
              className="button quiet"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Vazgeç
            </button>
          </div>
        </form>
      )}
      <p role="status" className={message ? undefined : "sr-only"}>
        {message}
      </p>
    </div>
  );
}
