"use client";
import { deviceStudyEpoch } from "@/lib/local-drafts";
import type { R19ReaderCatalog, R19Topic } from "@/lib/r19/types";
import type { AudioCue } from "@/lib/audio/lesson-timeline";
import {
  isGuidedOfflineChunk,
  maxOfflineAudioBytes,
  offlinePartBytes,
  offlineRecordingRange,
} from "@/lib/audio/offline-recording-range";
export type OfflineLesson = {
  scope: string;
  editionId: string;
  topic: R19Topic;
  catalog: R19ReaderCatalog;
  planId: string;
  recordingId?: string;
  cues: AudioCue[];
  audioReady: boolean;
  audioBytes?: number;
  audioSha256?: string;
  savedAt: string;
  hasAudio?: boolean;
  audioStored?: boolean;
};
type StoredLesson = { key: string; data: OfflineLesson };
type StoredAudio = { key: string; data: { scope: string; bytes: ArrayBuffer } };
const dbName = "deutscher-kater-offline-v1",
  storeName = "lessons",
  privateCache = "dk-r19-private-audio-v1",
  shellCache = "dk-r19-offline-shell-p25";
const scopeKey = "dk:r19:offline-scope";
const copiesKey = "dk:r19:offline-copies";
const clearKey = "dk:r19:offline-cleared";
const copiesEvent = "deutscher-kater:offline-copies";
const audioRecordKey = (scope: string, planId: string) =>
  "audio:" + scope + ":" + planId;
const recordingIdentity = (
  lesson: Pick<OfflineLesson, "planId" | "recordingId">,
) => lesson.recordingId ?? lesson.planId;
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const q = indexedDB.open(dbName, 1);
    q.onupgradeneeded = () => {
      q.result.createObjectStore(storeName, { keyPath: "key" });
    };
    q.onsuccess = () => resolve(q.result);
    q.onerror = () =>
      reject(Error("Bu tarayıcıda çevrimdışı kayıt açılamadı."));
  });
}
async function transaction<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode),
      q = run(tx.objectStore(storeName));
    tx.oncomplete = () => {
      resolve(q.result);
      db.close();
    };
    tx.onerror = tx.onabort = () => {
      reject(Error("Çevrimdışı kayıt tamamlanamadı."));
      db.close();
    };
  });
}
export function offlineScope() {
  try {
    return localStorage.getItem(scopeKey);
  } catch {
    return null;
  }
}
function copiesEpoch() {
  try {
    return localStorage.getItem(clearKey);
  } catch {
    return null;
  }
}
function announceCopies() {
  try {
    localStorage.setItem(copiesKey, crypto.randomUUID());
  } catch {}
  window.dispatchEvent(new Event(copiesEvent));
}
export function watchOfflineCopies(update: (scopeChanged: boolean) => void) {
  const local = () => update(false);
  const remote = (event: StorageEvent) => {
    if (!event.key || event.key === scopeKey) update(true);
    else if (event.key === copiesKey) update(false);
  };
  window.addEventListener(copiesEvent, local);
  window.addEventListener("storage", remote);
  return () => {
    window.removeEventListener(copiesEvent, local);
    window.removeEventListener("storage", remote);
  };
}
export async function activateOfflineScope(scope: string) {
  const epoch = deviceStudyEpoch();
  const previous = offlineScope();
  if (previous && previous !== scope) await clearOfflineStudy();
  if (epoch === deviceStudyEpoch()) localStorage.setItem(scopeKey, scope);
}
export async function clearOfflineStudy() {
  try {
    localStorage.removeItem(scopeKey);
  } catch {}
  await Promise.allSettled([
    transaction("readwrite", (s) => s.clear()),
    caches.delete(privateCache),
  ]);
  window.dispatchEvent(new Event(copiesEvent));
}
/** Removing downloads is not a sign-out. Fence work already in progress. */
export async function clearOfflineCopies() {
  if (!offlineScope()) return;
  localStorage.setItem(clearKey, crypto.randomUUID());
  const result = await Promise.allSettled([
    transaction("readwrite", (s) => s.clear()),
    caches.delete(privateCache),
  ]);
  if (offlineScope()) announceCopies();
  if (result.some((r) => r.status === "rejected"))
    throw Error("Cihazdaki kopyalar kaldırılamadı.");
}
export async function offlineLessonVersion(scope: string, topicCode: string) {
  if (offlineScope() !== scope) return null;
  const row = await transaction<StoredLesson | undefined>("readonly", (s) =>
    s.get(scope + ":" + topicCode),
  );
  if (offlineScope() !== scope || row?.data.scope !== scope) return null;
  const { planId, recordingId, hasAudio } = row.data;
  return { planId, recordingId, hasAudio: !!hasAudio };
}
export async function savedLessons() {
  const scope = offlineScope();
  if (!scope) return [];
  const all = await transaction<StoredLesson[]>("readonly", (s) =>
    s.getAll(IDBKeyRange.bound(scope + ":", scope + ":\uffff")),
  );
  return all
    .filter((row) => row.data.scope === scope)
    .map((row) => row.data)
    .sort((a, b) => a.topic.code.localeCompare(b.topic.code));
}
function audioKey(scope: string, planId: string) {
  return new Request(
    location.origin + "/__dk_saved_audio__/" + scope + "/" + planId,
  );
}
export async function savedAudio(lesson: OfflineLesson) {
  if (!lesson.hasAudio || offlineScope() !== lesson.scope) return null;
  try {
    const key = audioRecordKey(lesson.scope, recordingIdentity(lesson));
    const stored = await transaction<StoredAudio | undefined>("readonly", (s) =>
      s.get(key),
    );
    if (offlineScope() !== lesson.scope) return null;
    if (stored?.data.bytes.byteLength)
      return new Blob([stored.data.bytes], { type: "audio/mpeg" });
  } catch {}
  if (lesson.recordingId) return null;
  // Older saved lessons kept their audio in Cache Storage.
  try {
    const stored = await (
      await caches.open(privateCache)
    ).match(audioKey(lesson.scope, lesson.planId));
    const blob = await stored?.blob();
    return offlineScope() === lesson.scope && blob?.size ? blob : null;
  } catch {
    return null;
  }
}
export async function removeOfflineLesson(lesson: OfflineLesson) {
  if (offlineScope() !== lesson.scope) return;
  await transaction("readwrite", (s) => {
    s.delete(audioRecordKey(lesson.scope, recordingIdentity(lesson)));
    return s.delete(lesson.scope + ":" + lesson.topic.code);
  });
  await (
    await caches.open(privateCache)
  ).delete(audioKey(lesson.scope, lesson.planId));
  if (offlineScope() === lesson.scope) announceCopies();
}
async function cacheShell() {
  if (!("serviceWorker" in navigator))
    throw Error("Bu tarayıcı çevrimdışı okumayı desteklemiyor.");
  await navigator.serviceWorker.register("/dk-offline-sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const response = await fetch("/offline", { cache: "no-store" });
  if (!response.ok) throw Error("Çevrimdışı sayfa hazırlanamadı.");
  const html = await response.text(),
    doc = new DOMParser().parseFromString(html, "text/html");
  const assets = [
    ...new Set(
      Array.from(
        doc.querySelectorAll<HTMLScriptElement | HTMLLinkElement>(
          'script[src],link[rel="stylesheet"],link[rel="preload"][as="script"]',
        ),
      )
        .map((el) => (el instanceof HTMLScriptElement ? el.src : el.href))
        .filter((url) =>
          new URL(url, location.origin).pathname.startsWith("/_next/static/"),
        ),
    ),
  ];
  const cache = await caches.open(shellCache);
  await Promise.all(
    assets.map(async (asset) => {
      const resource = await fetch(asset);
      if (!resource.ok)
        throw Error("Çevrimdışı görünüm eksik kaldı. Yeniden deneyebilirsin.");
      await cache.put(asset, resource);
    }),
  );
  const headers = new Headers(response.headers);
  for (const key of ["content-encoding", "content-length", "set-cookie"])
    headers.delete(key);
  await cache.put(
    new Request(location.origin + "/offline"),
    new Response(html, { headers, status: response.status }),
  );
}
export async function saveOfflineLesson(
  topicCode: string,
  withAudio: boolean,
  expectedScope: string,
  signal: AbortSignal,
) {
  const epoch = deviceStudyEpoch();
  const initialCopies = copiesEpoch();
  const memberActive = () =>
    offlineScope() === expectedScope && deviceStudyEpoch() === epoch;
  const active = () => memberActive() && copiesEpoch() === initialCopies;
  const interrupted = () =>
    Error(
      memberActive()
        ? "Kopyalar bu sırada kaldırıldı. Dersi yeniden kaydedebilirsin."
        : "Oturum değişti. Sayfayı yeniden açabilirsin.",
    );
  const response = await fetch("/api/r19/offline?topic=" + topicCode, {
    cache: "no-store",
    signal,
  });
  if (response.status === 401 || response.status === 403) {
    if (memberActive()) await clearOfflineStudy();
    throw Error("Dersi kaydetmek için oturum açabilirsin.");
  }
  const bundle = await response.json();
  if (!response.ok) throw Error(bundle.error ?? "Ders kaydedilemedi.");
  const lesson = bundle as OfflineLesson;
  if (lesson.scope !== expectedScope)
    throw Error("Oturum değişti. Sayfayı yeniden açabilirsin.");
  if (!active()) throw interrupted();
  const key = expectedScope + ":" + topicCode;
  const mediaKey = audioRecordKey(expectedScope, recordingIdentity(lesson));
  let legacyAudio: ArrayBuffer | null = null;
  if (!withAudio) {
    const existing = await transaction<StoredLesson | undefined>(
      "readonly",
      (s) => s.get(key),
    );
    const previous = existing?.data;
    if (
      previous?.planId === lesson.planId &&
      recordingIdentity(previous) === recordingIdentity(lesson) &&
      previous.hasAudio &&
      !previous.audioStored
    )
      legacyAudio = (await (await savedAudio(previous))?.arrayBuffer()) ?? null;
  }
  await cacheShell();
  signal.throwIfAborted();
  let downloaded: ArrayBuffer | null = null;
  if (withAudio) {
    if (!lesson.audioReady)
      throw Error("Bu dersin hazır kaydı henüz yok. Metni kaydedebilirsin.");
    const params = new URLSearchParams({
      topic: topicCode,
      plan: lesson.planId,
    });
    if (lesson.recordingId) params.set("asset", lesson.recordingId);
    const url = "/api/r19/offline/audio?" + params;
    const size = lesson.audioBytes,
      expectedSha = lesson.audioSha256;
    if (lesson.recordingId && size !== undefined && expectedSha !== undefined) {
      if (
        !Number.isSafeInteger(size) ||
        size < 1 ||
        size > maxOfflineAudioBytes ||
        !/^[a-f0-9]{64}$/u.test(expectedSha)
      )
        throw Error("Ses kaydı doğrulanamadı.");
      const received = new Uint8Array(size);
      for (let start = 0; start < size; start += offlinePartBytes) {
        if (!active()) throw interrupted();
        signal.throwIfAborted();
        const end = Math.min(start + offlinePartBytes, size) - 1;
        const range = offlineRecordingRange(`bytes=${start}-${end}`, size)!;
        const audio = await fetch(url, {
          cache: "no-store",
          signal,
          headers: { Range: range.header },
        });
        if (!isGuidedOfflineChunk(audio, range))
          throw Error("Ses kaydedilemedi. Yeniden deneyebilirsin.");
        const bytes = await audio.arrayBuffer();
        if (bytes.byteLength !== range.size)
          throw Error("Ses kaydı eksik kaldı.");
        received.set(new Uint8Array(bytes), start);
      }
      const sha = new Uint8Array(
        await crypto.subtle.digest("SHA-256", received),
      );
      if (
        Array.from(sha, (b) => b.toString(16).padStart(2, "0")).join("") !==
        expectedSha
      )
        throw Error("Ses kaydı doğrulanamadı. Yeniden deneyebilirsin.");
      downloaded = received.buffer;
    } else {
      const audio = await fetch(url, { cache: "no-store", signal });
      if (
        !audio.ok ||
        !audio.headers.get("content-type")?.startsWith("audio/mpeg")
      )
        throw Error("Ses kaydedilemedi. Yeniden deneyebilirsin.");
      const bytes = await audio.arrayBuffer();
      if (!bytes.byteLength || bytes.byteLength > maxOfflineAudioBytes)
        throw Error("Ses kaydı bu cihazda saklanamadı.");
      downloaded = bytes;
    }
  }
  signal.throwIfAborted();
  if (!active()) throw interrupted();
  lesson.savedAt = new Date().toISOString();
  // Use binary data rather than a Blob (unsupported by some private WebKit
  // stores). Separate keys keep large recordings out of the lesson list.
  // Commit both records together and keep audio that another tab just saved.
  try {
    await transaction<StoredLesson | undefined>("readwrite", (s) => {
      const read = s.get(key);
      read.onsuccess = () => {
        if (!active() || signal.aborted) {
          s.transaction.abort();
          return;
        }
        const current: OfflineLesson | undefined = read.result?.data;
        const sameAudio =
          current?.planId === lesson.planId &&
          current.hasAudio &&
          recordingIdentity(current) === recordingIdentity(lesson);
        const alreadyStored = sameAudio && current.audioStored;
        const bytes =
          downloaded ?? (sameAudio && !alreadyStored ? legacyAudio : null);
        lesson.hasAudio = !!(bytes || alreadyStored);
        lesson.audioStored = lesson.hasAudio;
        if (bytes) {
          // Keep media rows out of the lesson list in an older open tab, too.
          s.put({
            key: mediaKey,
            data: { scope: "audio:" + expectedScope, bytes },
          } satisfies StoredAudio);
        }
        if (current && recordingIdentity(current) !== recordingIdentity(lesson))
          s.delete(audioRecordKey(expectedScope, recordingIdentity(current)));
        s.put({ key, data: lesson });
      };
      return read;
    });
  } catch (error) {
    if (!active()) throw interrupted();
    throw error;
  }
  if (!active()) {
    await transaction("readwrite", (s) => {
      const read = s.get(key);
      read.onsuccess = () => {
        const current: OfflineLesson | undefined = read.result?.data;
        if (
          current?.savedAt !== lesson.savedAt ||
          current.planId !== lesson.planId ||
          recordingIdentity(current) !== recordingIdentity(lesson)
        )
          return;
        s.delete(mediaKey);
        s.delete(key);
      };
      return read;
    });
    throw interrupted();
  }
  announceCopies();
  return lesson;
}
export async function clearDeviceStudy() {
  try {
    const keys = Object.keys(localStorage).filter((key) =>
      key.startsWith("dk:r19:"),
    );
    for (const key of keys) localStorage.removeItem(key);
  } catch {}
  await clearOfflineStudy();
}
