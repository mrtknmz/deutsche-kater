"use client";
import { useRef, useState } from "react";
import {
  loadWorkspace,
  storeWorkspace,
  WorkspaceError,
} from "@/lib/workspace-client";
import {
  readLessonPosition,
  lessonPositionUpdatedAt,
  writeLessonPosition,
} from "./lesson-resume";
type Position = { position: number; duration: number; speed: number };
export function useLessonProgress(
  topicCode: string,
  playbackId: string,
  localKey: string,
  offline: boolean,
) {
  const revision = useRef(0),
    ready = useRef(false),
    blocked = useRef(false),
    saving = useRef(false),
    lastCloud = useRef(0);
  const queued = useRef<{
    position: number | null;
    duration: number;
    speed: number;
  } | null>(null);
  const [other, setOther] = useState<Position | null>(null);
  const key = "playback:" + topicCode + ":" + playbackId;
  async function initial(signal: AbortSignal) {
    const local = readLessonPosition(localKey);
    if (offline) return { position: local, speed: null };
    try {
      const saved = await loadWorkspace(key, signal);
      signal.throwIfAborted();
      revision.current = saved.revision;
      ready.current = true;
      const value = saved.value as Position | null;
      if (
        value === null &&
        saved.revision > 0 &&
        Date.parse(saved.updatedAt) > lessonPositionUpdatedAt(localKey)
      ) {
        writeLessonPosition(localKey, null);
        choose();
        return { position: null, speed: null };
      }
      if (
        value &&
        Number.isFinite(value.position) &&
        Number.isFinite(value.duration) &&
        Number.isFinite(value.speed)
      ) {
        if (local === null)
          return lessonPositionUpdatedAt(localKey) > Date.parse(saved.updatedAt)
            ? { position: null, speed: null }
            : { position: value.position, speed: value.speed };
        if (Math.abs(value.position - local) > 5) {
          blocked.current = true;
          setOther(value);
        }
      }
    } catch {
      signal.throwIfAborted();
    }
    return { position: local, speed: null };
  }
  async function persist(
    position: number | null,
    duration: number,
    speed: number,
    force = false,
  ) {
    if (
      offline ||
      !ready.current ||
      blocked.current ||
      !Number.isFinite(duration) ||
      (!force && Date.now() - lastCloud.current < 10000)
    )
      return;
    if (saving.current) {
      if (force) queued.current = { position, duration, speed };
      return;
    }
    saving.current = true;
    lastCloud.current = Date.now();
    try {
      const saved = await storeWorkspace(
        key,
        position === null ? null : { position, duration, speed },
        revision.current,
      );
      revision.current = saved.revision;
    } catch (e) {
      if (e instanceof WorkspaceError && e.status === 409) {
        try {
          const latest = await loadWorkspace(key);
          revision.current = latest.revision;
          blocked.current = true;
          setOther(
            (latest.value as Position | null) ?? {
              position: 0,
              duration,
              speed,
            },
          );
        } catch {}
      }
    } finally {
      saving.current = false;
      const next = queued.current;
      queued.current = null;
      if (next && !blocked.current)
        void persist(next.position, next.duration, next.speed, true);
    }
  }
  function choose() {
    blocked.current = false;
    setOther(null);
  }
  return { initial, persist, other, choose };
}
