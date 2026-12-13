"use client";
import { deviceStudyEpoch } from "@/lib/local-drafts";

import { Headphones, Repeat2, RotateCcw, RotateCw, X } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { listenForAudioFocus, takeAudioFocus } from "@/lib/audio-focus";
import { cueAt, lessonCues, type AudioCue } from "@/lib/audio/lesson-timeline";
import { useLessonProgress } from "@/lib/audio/use-lesson-progress";
import { joinedLessonWav, lessonPcm } from "@/lib/audio/lesson-wav";
import {
  requestLessonTrack as requestTrack,
  type RequestKey,
} from "@/lib/audio/lesson-request";

import {
  lessonTimeLabel,
  usefulLessonPosition,
  writeLessonPosition,
} from "@/lib/audio/lesson-resume";

type Phase =
  "idle" | "loading" | "ready" | "playing" | "paused" | "finished" | "error";

const fallback = "Dersin sesi şu anda hazırlanamadı. Yeniden deneyebilirsin.";

function waitForMetadata(audio: HTMLAudioElement, signal: AbortSignal) {
  if (audio.readyState >= 1) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: unknown) => {
      window.clearTimeout(timeout);
      audio.removeEventListener("loadedmetadata", ready);
      audio.removeEventListener("error", failed);
      signal.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve();
    };
    const ready = () => finish();
    const failed = () => finish(new Error(fallback));
    const abort = () =>
      finish(signal.reason ?? new DOMException("Aborted", "AbortError"));
    const timeout = window.setTimeout(failed, 15_000);
    audio.addEventListener("loadedmetadata", ready, { once: true });
    audio.addEventListener("error", failed, { once: true });
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    else if (audio.error) failed();
    else if (audio.readyState >= 1) ready();
  });
}

export function R19Narration({
  heading,
  playbackScope,
  localAudio,
  recordingId,
  offline = false,
  ...key
}: RequestKey & {
  heading: ReactNode;
  playbackScope: string;
  localAudio?: { url: string; cues: AudioCue[] };
  recordingId?: string;
  offline?: boolean;
}) {
  const [epoch] = useState(deviceStudyEpoch);
  const playbackId = recordingId ?? key.planId;
  const positionKey = `dk:r19:lesson-position:${playbackScope}:${playbackId}`;
  const cloud = useLessonProgress(
    key.topicCode,
    playbackId,
    positionKey,
    offline || !!localAudio,
  );
  const cloudPersist = useRef(cloud.persist);
  useEffect(() => {
    cloudPersist.current = cloud.persist;
  }, [cloud.persist]);
  const [cues, setCues] = useState<AudioCue[]>([]),
    [cueIndex, setCueIndex] = useState(0),
    [tracking, setTracking] = useState(false),
    [loopIndex, setLoopIndex] = useState<number | null>(null);
  const masthead = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLAudioElement>(null);
  const startButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const focusTarget = useRef<"start" | "close" | null>(null);
  const playbackSpeed = useRef(1);
  const pending = useRef<AbortController | null>(null);
  const blobUrl = useRef<string | null>(null);
  const loaded = useRef(false);
  const lastStored = useRef<number | null>(null);
  const [resumedAt, setResumedAt] = useState<number | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [hasTrack, setHasTrack] = useState(false);
  const [error, setError] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const open = phase !== "idle";
  const remember = useCallback(
    (audio: HTMLAudioElement | null, force = false) => {
      if (epoch !== deviceStudyEpoch()) return;
      if (!audio || !loaded.current || !Number.isFinite(audio.duration)) return;
      const position = usefulLessonPosition(audio.currentTime, audio.duration);
      const previous = lastStored.current;
      // A paused tab must not overwrite a newer position from another tab.
      if (previous === position) return;
      if (
        !force &&
        previous !== null &&
        position !== null &&
        Math.abs(previous - position) < 4
      )
        return;
      lastStored.current = position;
      writeLessonPosition(positionKey, position);
      void cloudPersist.current(
        position,
        audio.duration,
        audio.playbackRate,
        force,
      );
    },
    [positionKey, epoch],
  );

  useEffect(() => {
    if (focusTarget.current === "close" && open)
      closeButton.current?.focus({ preventScroll: true });
    else if (focusTarget.current === "start" && !open)
      startButton.current?.focus({ preventScroll: true });
    else return;
    focusTarget.current = null;
  }, [open]);

  useEffect(() => {
    const audio = player.current;
    const pageExit = () => remember(audio, true);
    window.addEventListener("pagehide", pageExit);
    const dispose = listenForAudioFocus("lesson", () => {
      const request = pending.current;
      pending.current = null;
      request?.abort();
      if (audio && !audio.paused) {
        remember(audio, true);
        audio.pause();
      }
      setPhase((current) =>
        current === "playing" || current === "loading" ? "paused" : current,
      );
    });
    return () => {
      window.removeEventListener("pagehide", pageExit);
      remember(audio, true);
      dispose();
      pending.current?.abort();
      pending.current = null;
      audio?.pause();
      if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
    };
  }, [remember]);

  useEffect(() => {
    if (!tracking || !hasTrack || !cues[cueIndex]) return;
    const elements = cues[cueIndex]!.anchors.map((id) =>
      document.getElementById(id),
    ).filter(
      (el): el is HTMLElement =>
        !!el && !!masthead.current?.closest(".r19-lesson")?.contains(el),
    );
    for (const element of elements) element.classList.add("r19-audio-active");
    if (phase === "playing")
      elements[0]?.scrollIntoView({ block: "center", behavior: "instant" });
    return () => {
      for (const element of elements)
        element.classList.remove("r19-audio-active");
    };
  }, [tracking, hasTrack, cues, cueIndex, phase]);

  function unload() {
    const audio = player.current;
    loaded.current = false;
    audio?.pause();
    audio?.removeAttribute("src");
    audio?.load();
    if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
    blobUrl.current = null;
    setHasTrack(false);
  }

  async function play(audio: HTMLAudioElement) {
    try {
      await audio.play();
    } catch (failure) {
      if (!(
        failure instanceof DOMException &&
        ["NotAllowedError", "AbortError"].includes(failure.name)
      ))
        throw failure;
    }
  }

  async function prepare() {
    takeAudioFocus("lesson");
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    unload();
    setError("");
    setRetrying(false);
    setResumedAt(null);
    setProgress(null);
    setCues([]);
    setCueIndex(0);
    setLoopIndex(null);
    setPhase("loading");
    try {
      if (offline && !localAudio)
        throw Error("Bu dersin sesi cihazda saklanmamış. Metni okuyabilirsin.");
      const [manifest, restored] = await Promise.all([
        localAudio
          ? Promise.resolve({
              audioUrl: localAudio.url,
              mimeType: "audio/mpeg" as const,
              cues: localAudio.cues,
            })
          : requestTrack(key, request.signal),
        cloud.initial(request.signal),
      ]);
      request.signal.throwIfAborted();
      let source: string;
      if ("audioUrl" in manifest) {
        source = manifest.audioUrl;
        setCues(manifest.cues ?? []);
      } else {
        const total = manifest.partCount;
        const chunks: Uint8Array<ArrayBuffer>[] = Array.from({ length: total });
        let next = 0;
        let done = 0;
        setProgress({ done, total });
        await Promise.all(
          Array.from({ length: Math.min(2, total) }, async () => {
            while (next < total && !request.signal.aborted) {
              const index = next++;
              const clip = await requestTrack(
                key,
                request.signal,
                index,
                () => {
                  if (pending.current === request) setRetrying(true);
                },
              );
              if (!("audioUrl" in clip) || clip.mimeType !== "audio/wav")
                throw Error(fallback);
              const file = await fetch(clip.audioUrl, {
                signal: request.signal,
              });
              if (!file.ok) throw Error(fallback);
              chunks[index] = lessonPcm(await file.arrayBuffer());
              if (pending.current === request)
                setProgress({ done: ++done, total });
            }
          }),
        );
        request.signal.throwIfAborted();
        if (manifest.sections.length === chunks.length)
          setCues(
            lessonCues(
              manifest.sections,
              chunks.map((c) => c.byteLength),
            ),
          );
        source = URL.createObjectURL(joinedLessonWav(chunks));
        blobUrl.current = source;
      }
      if (pending.current !== request || !player.current) return;
      const audio = player.current;
      audio.src = source;
      audio.playbackRate = playbackSpeed.current;
      audio.preservesPitch = true;
      lastStored.current = restored.position;
      if (restored.speed !== null) {
        playbackSpeed.current = restored.speed;
        setSpeed(restored.speed);
        audio.playbackRate = restored.speed;
      }
      if (lastStored.current !== null) {
        await waitForMetadata(audio, request.signal);
        request.signal.throwIfAborted();
        const offset = usefulLessonPosition(lastStored.current, audio.duration);
        lastStored.current = offset;
        if (offset === null) writeLessonPosition(positionKey, null);
        else {
          audio.currentTime = offset;
          setResumedAt(offset);
        }
      }
      loaded.current = true;
      setHasTrack(true);
      setPhase("ready");
      await play(audio);
    } catch (failure) {
      if (pending.current !== request) return;
      request.abort();
      unload();
      setError(
        failure instanceof Error && !(failure instanceof TypeError)
          ? failure.message
          : fallback,
      );
      setPhase("error");
    } finally {
      if (pending.current === request) pending.current = null;
    }
  }

  function close() {
    remember(player.current, true);
    focusTarget.current = "start";
    pending.current?.abort();
    pending.current = null;
    unload();
    setError("");
    setPhase("idle");
  }

  function replay() {
    if (epoch !== deviceStudyEpoch()) return;
    const audio = player.current;
    if (!audio || !loaded.current) return void prepare();
    takeAudioFocus("lesson");
    lastStored.current = null;
    writeLessonPosition(positionKey, null);
    setResumedAt(null);
    audio.currentTime = 0;
    cloud.choose();
    void cloudPersist.current(null, audio.duration, audio.playbackRate, true);
    setPhase("ready");
    void play(audio).catch(() => {
      unload();
      setError(fallback);
      setPhase("error");
    });
  }

  return (
    <div
      ref={masthead}
      className="r19-lesson-masthead"
      data-player-open={open || undefined}
    >
      {heading}
      <section
        className="r19-narration"
        aria-label="Sesli ders"
        data-open={open || undefined}
      >
        {!open ? (
          <button
            ref={startButton}
            type="button"
            className="button secondary r19-narration-start"
            aria-label="Dersi dinle"
            title="Dersi dinle"
            disabled={offline && !localAudio}
            onClick={() => {
              focusTarget.current = "close";
              void prepare();
            }}
          >
            <Headphones size={17} aria-hidden />
            <span className="r19-narration-start-label">Dersi dinle</span>
          </button>
        ) : (
          <>
            <div className="r19-narration-head">
              <h2>
                <Headphones size={17} aria-hidden /> Sesli ders
              </h2>
              <label className="r19-narration-speed">
                <span>Hız</span>
                <select
                  value={speed}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    playbackSpeed.current = value;
                    setSpeed(value);
                    if (player.current) player.current.playbackRate = value;
                  }}
                >
                  <option value={0.8}>0,8×</option>
                  <option value={1}>1×</option>
                  <option value={1.15}>1,15×</option>
                </select>
              </label>
              <button
                ref={closeButton}
                type="button"
                className="button quiet r19-narration-close"
                aria-label="Sesli dersi kapat"
                onClick={close}
              >
                <X size={18} aria-hidden />
              </button>
            </div>
            {phase === "loading" && (
              <div className="r19-narration-preparing">
                <p role="status">
                  {retrying
                    ? "Sesin bir bölümü yeniden hazırlanıyor…"
                    : "Dersin sesi hazırlanıyor…"}
                </p>
                {progress && (
                  <progress
                    aria-label="Sesin hazırlanma durumu"
                    value={progress.done}
                    max={progress.total}
                  />
                )}
              </div>
            )}
            {phase === "error" && (
              <p role="alert" className="r19-narration-error">
                {error}
              </p>
            )}
            {phase === "finished" && <p role="status">Dersin sonuna geldin.</p>}
            {resumedAt !== null && hasTrack && phase !== "finished" && (
              <div className="r19-narration-resume">
                <span role="status">
                  Kaldığın yer · {lessonTimeLabel(resumedAt)}
                </span>
                <button type="button" className="button quiet" onClick={replay}>
                  Baştan dinle
                </button>
              </div>
            )}
            {hasTrack && cloud.other && (
              <div className="r19-narration-resume">
                <span>
                  Diğer cihazdaki konum ·{" "}
                  {lessonTimeLabel(cloud.other.position)}
                </span>
                <button
                  className="button quiet"
                  onClick={() => {
                    if (player.current && cloud.other) {
                      player.current.currentTime = Math.min(
                        cloud.other.position,
                        player.current.duration || 0,
                      );
                      player.current.playbackRate = cloud.other.speed;
                      setSpeed(cloud.other.speed);
                      playbackSpeed.current = cloud.other.speed;
                      cloud.choose();
                      remember(player.current, true);
                      void cloud.persist(
                        usefulLessonPosition(
                          player.current.currentTime,
                          player.current.duration,
                        ),
                        player.current.duration,
                        player.current.playbackRate,
                        true,
                      );
                    }
                  }}
                >
                  Oradan devam et
                </button>
                <button
                  className="button quiet"
                  onClick={() => {
                    cloud.choose();
                    const audio = player.current;
                    if (audio) {
                      remember(audio, true);
                      void cloud.persist(
                        usefulLessonPosition(audio.currentTime, audio.duration),
                        audio.duration,
                        audio.playbackRate,
                        true,
                      );
                    }
                  }}
                >
                  Buradan devam et
                </button>
              </div>
            )}
            {hasTrack && (
              <div className="r19-audio-tools">
                <button
                  className="button quiet"
                  aria-label="10 saniye geri"
                  onClick={() => {
                    if (player.current)
                      player.current.currentTime = Math.max(
                        0,
                        player.current.currentTime - 10,
                      );
                  }}
                >
                  <RotateCcw size={15} aria-hidden />
                  10 sn
                </button>
                <button
                  className="button quiet"
                  aria-label="10 saniye ileri"
                  onClick={() => {
                    if (player.current)
                      player.current.currentTime = Math.min(
                        player.current.duration,
                        player.current.currentTime + 10,
                      );
                  }}
                >
                  <RotateCw size={15} aria-hidden />
                  10 sn
                </button>
                {!!cues.length && (
                  <>
                    <label>
                      <span className="sr-only">Sesin bölümü</span>
                      <select
                        value={loopIndex ?? cueIndex}
                        onChange={(e) => {
                          const index = Number(e.target.value);
                          setCueIndex(index);
                          if (loopIndex !== null) setLoopIndex(index);
                          if (player.current)
                            player.current.currentTime = cues[index]!.start;
                        }}
                      >
                        {cues.map((c) => (
                          <option key={c.index} value={c.index}>
                            {c.index + 1} · {c.label.slice(0, 64)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      className="button quiet"
                      aria-pressed={loopIndex !== null}
                      onClick={() =>
                        setLoopIndex(loopIndex === null ? cueIndex : null)
                      }
                    >
                      <Repeat2 size={15} aria-hidden />
                      Bölümü tekrarla
                    </button>
                    <label>
                      <input
                        type="checkbox"
                        checked={tracking}
                        onChange={(e) => setTracking(e.target.checked)}
                      />
                      Metni izle
                    </label>
                  </>
                )}
              </div>
            )}
            {(phase === "error" ||
              (phase === "paused" && !hasTrack) ||
              phase === "finished") && (
              <button
                type="button"
                className="button secondary"
                onClick={phase === "finished" ? replay : () => void prepare()}
              >
                {phase === "finished"
                  ? "Baştan dinle"
                  : phase === "error"
                    ? "Yeniden dene"
                    : "Devam et"}
              </button>
            )}
          </>
        )}
        <audio
          ref={player}
          aria-label="Sesli ders oynatıcısı"
          className="audio-player r19-narration-player"
          controls
          hidden={!hasTrack || phase === "finished"}
          preload="metadata"
          onPlay={(event) => {
            if (loaded.current && !event.currentTarget.paused) {
              takeAudioFocus("lesson");
              setPhase("playing");
            }
          }}
          onTimeUpdate={(event) => {
            const audio = event.currentTarget;
            if (
              loopIndex !== null &&
              cues[loopIndex] &&
              audio.currentTime >= cues[loopIndex]!.end
            )
              audio.currentTime = cues[loopIndex]!.start;
            if (cues.length) setCueIndex(cueAt(cues, audio.currentTime));
            remember(audio);
          }}
          onSeeked={(event) => remember(event.currentTarget, true)}
          onPause={(event) => {
            if (loaded.current) {
              remember(event.currentTarget, true);
              setPhase((current) =>
                current === "playing" ? "paused" : current,
              );
            }
          }}
          onEnded={() => {
            if (loaded.current && player.current?.ended) {
              writeLessonPosition(positionKey, null);
              lastStored.current = null;
              setResumedAt(null);
              void cloudPersist.current(
                null,
                player.current.duration,
                player.current.playbackRate,
                true,
              );
              setPhase("finished");
            }
          }}
          onError={() => {
            if (loaded.current) {
              unload();
              setError(fallback);
              setPhase("error");
            }
          }}
        />
      </section>
    </div>
  );
}
