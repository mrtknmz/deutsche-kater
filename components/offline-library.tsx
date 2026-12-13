"use client";
import { useEffect, useState } from "react";
import Link from "@/components/study-link";
import {
  savedLessons,
  savedAudio,
  removeOfflineLesson,
  clearOfflineCopies,
  watchOfflineCopies,
  type OfflineLesson,
} from "@/lib/offline-study";
import { R19Reader } from "./r19-reader";
import { R19ReaderControls } from "./r19-reader-controls";
import { R19Narration } from "./r19-narration";

const libraryReadError = "Bu cihazdaki dersler açılamadı.";
const audioReadError =
  "Bu dersin sesi cihazda açılamadı. Ders metnini okumaya devam edebilirsin.";

export function OfflineLibrary() {
  const [lessons, setLessons] = useState<OfflineLesson[]>([]),
    [selected, setSelected] = useState(""),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [confirm, setConfirm] = useState(""),
    [audio, setAudio] = useState<{ lesson: OfflineLesson; url: string } | null>(
      null,
    ),
    [unreadableAudio, setUnreadableAudio] = useState<OfflineLesson | null>(
      null,
    );
  const current = lessons.find((l) => l.topic.code === selected);
  const playable = current && audio?.lesson === current ? audio.url : undefined;
  useEffect(() => {
    let cancelled = false;
    let revision = 0;
    let initial = new URLSearchParams(location.search).get("topic") ?? "";
    const refresh = (scopeChanged: boolean) => {
      const id = ++revision;
      if (scopeChanged) {
        initial = "";
        setLessons([]);
        setSelected("");
        setConfirm("");
        setAudio(null);
        setUnreadableAudio(null);
      }
      void savedLessons().then(
        (items) => {
          if (cancelled || id !== revision) return;
          const wanted = initial;
          initial = "";
          setLessons((old) =>
            items.map(
              (item) =>
                old.find(
                  (row) =>
                    row.scope === item.scope &&
                    row.topic.code === item.topic.code &&
                    row.savedAt === item.savedAt &&
                    row.planId === item.planId &&
                    row.recordingId === item.recordingId &&
                    row.hasAudio === item.hasAudio,
                ) ?? item,
            ),
          );
          setSelected((value) =>
            items.some((row) => row.topic.code === (wanted || value))
              ? wanted || value
              : "",
          );
          setLoading(false);
          setError((message) => (message === libraryReadError ? "" : message));
        },
        () => {
          if (!cancelled && id === revision) {
            setLoading(false);
            setError(libraryReadError);
          }
        },
      );
    };
    refresh(false);
    const unwatch = watchOfflineCopies(refresh);
    return () => {
      cancelled = true;
      unwatch();
    };
  }, []);
  useEffect(() => {
    if (!current?.hasAudio) return;
    const lesson = current;
    let cancelled = false,
      url: string | undefined;
    void savedAudio(lesson)
      .then((blob) => {
        if (cancelled) return;
        if (!blob) {
          setUnreadableAudio(lesson);
          return;
        }
        url = URL.createObjectURL(blob);
        setAudio({ lesson, url });
        setUnreadableAudio(null);
      })
      .catch(() => {
        if (!cancelled) setUnreadableAudio(lesson);
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [current]);
  function open(code: string) {
    setAudio(null);
    setUnreadableAudio(null);
    setSelected(code);
    setError("");
    history.replaceState(
      null,
      "",
      code ? "/offline?topic=" + code : "/offline",
    );
    window.scrollTo(0, 0);
  }
  return (
    <main id="main" className="offline-page">
      <nav aria-label="Çevrimdışı dersler">
        <Link className="text-link" href="/">
          Siteye dön
        </Link>
        {current && (
          <button className="button quiet" onClick={() => open("")}>
            Kayıtlı dersler
          </button>
        )}
      </nav>
      {loading ? (
        <p role="status">Kayıtlı dersler açılıyor…</p>
      ) : current ? (
        <div className="r19-lesson">
          <R19Narration
            key={current.planId + (playable ?? "")}
            heading={
              <div className="page-heading">
                <h1>{current.topic.title}</h1>
                <p lang="de">{current.topic.de_title}</p>
              </div>
            }
            editionId={current.editionId}
            topicCode={current.topic.code}
            planId={current.planId}
            playbackScope={current.scope}
            recordingId={current.recordingId}
            localAudio={
              playable ? { url: playable, cues: current.cues } : undefined
            }
            offline
          />
          {unreadableAudio === current && (
            <p className="alert" role="status">
              {audioReadError}
            </p>
          )}
          <R19ReaderControls scope={current.scope} offline />
          <R19Reader topic={current.topic} catalog={current.catalog} />
        </div>
      ) : (
        <>
          <h1>Kayıtlı dersler</h1>
          {lessons.length ? (
            <ul className="offline-list">
              {lessons.map((l) => (
                <li key={l.topic.code}>
                  <div>
                    <button
                      className="text-link"
                      onClick={() => open(l.topic.code)}
                    >
                      {l.topic.title}
                    </button>
                    <small className="muted">
                      {" "}
                      · {l.hasAudio ? "Metin ve ses" : "Metin"}
                    </small>
                    {confirm === l.topic.code && (
                      <div>
                        <p>Bu cihazdaki kopya kaldırılsın mı?</p>
                        <div className="row">
                          <button
                            className="button secondary"
                            onClick={() => setConfirm("")}
                          >
                            Vazgeç
                          </button>
                          <button
                            className="button quiet"
                            onClick={async () => {
                              try {
                                await removeOfflineLesson(l);
                                setLessons((items) =>
                                  items.filter(
                                    (i) => i.topic.code !== l.topic.code,
                                  ),
                                );
                                setConfirm("");
                              } catch {
                                setError("Cihazdaki kopya kaldırılamadı.");
                              }
                            }}
                          >
                            Kopyayı kaldır
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                  <button
                    className="button quiet"
                    onClick={() => setConfirm(l.topic.code)}
                  >
                    Kaldır
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>
              Bu cihazda kayıtlı ders yok. İnternet bağlantısıyla bir dersteki
              Çevrimdışı kaydet düğmesinden ekleyebilirsin.
            </p>
          )}
          {!!lessons.length && (
            <details>
              <summary>Cihazdaki tüm kopyalar</summary>
              <p>Kayıtlı dersler ve sesleri bu cihazdan kaldırılır.</p>
              <button
                className="button secondary"
                onClick={async () => {
                  try {
                    await clearOfflineCopies();
                    setLessons([]);
                    setSelected("");
                    setConfirm("");
                    setError("");
                  } catch {
                    setError("Cihazdaki kopyalar kaldırılamadı.");
                  }
                }}
              >
                Tüm kopyaları kaldır
              </button>
            </details>
          )}
        </>
      )}
      {error && (
        <p className="alert danger" role="alert">
          {error}
        </p>
      )}
    </main>
  );
}
