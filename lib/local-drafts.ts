"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  loadWorkspace,
  storeWorkspace,
  WorkspaceError,
} from "./workspace-client";

const prefix = "dk:r19:draft:";
const eventName = "deutscher-kater:draft-change";
const memory = new Map<string, string>();
const memoryOnly = new Set<string>();
const serverSnapshot = () => "";
type RemoteBase = { revision: number; text: string | null };
type Draft = {
  version: 1;
  text: string;
  at: number;
  dirty?: boolean;
  remote?: RemoteBase;
  conflict?: RemoteBase;
  localOnly?: boolean;
};
const remoteBases = new Map<string, RemoteBase>();
const suppressed = new Set<string>();
const inFlight = new Map<string, Promise<unknown>>();
let draftEpoch = 0;
let draftSessionActive = true;
export function beginDraftSession() {
  draftSessionActive = true;
}
export function endDraftSession() {
  draftSessionActive = false;
  clearLocalDrafts();
}
export function deviceStudyEpoch() {
  return draftEpoch;
}
function remoteKey(key: string) {
  const task = /^dk:r19:draft:[a-f0-9]{24}:(.+)$/u.exec(key)?.[1];
  return task && /^(?:practice:|tutor:|note:|word:|followup:)/u.test(task)
    ? "draft:" + task
    : null;
}
function envelope(raw: string): Draft | undefined {
  try {
    const value = JSON.parse(raw) as Draft;
    if (
      value.version === 1 &&
      typeof value.text === "string" &&
      value.text.length <= 12000 &&
      typeof value.at === "number"
    )
      return value;
  } catch {}
}
function put(key: string, draft: Draft | null) {
  if (draft && !draftSessionActive) return;
  const value = draft ? JSON.stringify(draft) : null;
  if (value) memory.set(key, value);
  else memory.delete(key);
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
    memoryOnly.delete(key);
  } catch {
    memoryOnly.add(key);
  }
  window.dispatchEvent(new CustomEvent(eventName, { detail: key }));
}
function remoteText(value: unknown): string | null {
  return value &&
    typeof value === "object" &&
    "text" in value &&
    typeof value.text === "string" &&
    value.text.length <= 12000
    ? value.text
    : null;
}
async function clearRemote(key: string, previous: Draft) {
  const epoch = draftEpoch;
  if (!draftSessionActive) return;
  const target = remoteKey(key);
  if (!target) return;
  await inFlight.get(key)?.catch(() => {});
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!draftSessionActive || epoch !== draftEpoch) return;
    try {
      const current = await loadWorkspace(target),
        text = remoteText(current.value);
      if (!draftSessionActive || epoch !== draftEpoch) return;
      if (
        text !== null &&
        text !== previous.text &&
        text !== previous.remote?.text
      )
        return;
      if (text === null) {
        remoteBases.set(key, { revision: current.revision, text: null });
        return;
      }
      const cleared = await storeWorkspace(target, null, current.revision);
      remoteBases.set(key, { revision: cleared.revision, text: null });
      return;
    } catch (error) {
      if (!(error instanceof WorkspaceError) || error.status !== 409) return;
    }
  }
}

function snapshot(key: string) {
  if (memoryOnly.has(key)) return memory.get(key) ?? "";
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return memory.get(key) ?? "";
  }
}

export function draftKey(scope: string, task: string) {
  return prefix + scope + ":" + task;
}

type WordReviewIntent = { key: string; requestId: string };

export type PracticeSubmissionIntent = {
  key: string;
  requestId: string;
  responseMs: number | null;
  retryOf: number | null;
};

function practiceIntent(raw: string) {
  try {
    const value = JSON.parse(raw) as Omit<PracticeSubmissionIntent, "key">;
    if (
      /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u.test(
        value.requestId,
      ) &&
      (value.responseMs === null ||
        (Number.isInteger(value.responseMs) &&
          value.responseMs >= 0 &&
          value.responseMs <= 3600000)) &&
      (value.retryOf === null ||
        (Number.isSafeInteger(value.retryOf) && value.retryOf > 0))
    )
      return {
        requestId: value.requestId,
        responseMs: value.responseMs,
        retryOf: value.retryOf,
      };
  } catch {
    // Corrupt recovery data cannot choose a submission identifier.
  }
}

export async function rememberPracticeSubmission(
  scope: string,
  target: string,
  signature: string,
  epoch: number,
  proposed: Pick<PracticeSubmissionIntent, "responseMs" | "retryOf">,
): Promise<PracticeSubmissionIntent | null> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(signature),
  );
  if (!draftSessionActive || epoch !== draftEpoch) return null;
  const fingerprint = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  // Keep only recovery metadata and a one-way answer fingerprint on this
  // device. The answer remains in its separately scoped draft.
  const key = draftKey(scope, `practice-request:${target}:${fingerprint}`);
  const previous = practiceIntent(snapshot(key));
  if (previous) return { key, ...previous };
  const value = { requestId: crypto.randomUUID(), ...proposed };
  const raw = JSON.stringify(value);
  memory.set(key, raw);
  try {
    localStorage.setItem(key, raw);
    memoryOnly.delete(key);
  } catch {
    memoryOnly.add(key);
  }
  return { key, ...value };
}

export function acknowledgePracticeSubmission(
  intent: PracticeSubmissionIntent,
  epoch: number,
) {
  if (
    !draftSessionActive ||
    epoch !== draftEpoch ||
    practiceIntent(snapshot(intent.key))?.requestId !== intent.requestId
  )
    return;
  memory.delete(intent.key);
  try {
    localStorage.removeItem(intent.key);
    memoryOnly.delete(intent.key);
  } catch {
    memoryOnly.add(intent.key);
  }
}

export async function rememberWordReview(
  scope: string,
  target: string,
  signature: string,
  epoch: number,
): Promise<WordReviewIntent | null> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(signature),
  );
  if (!draftSessionActive || epoch !== draftEpoch) return null;
  const fingerprint = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  // This is device-local recovery data, not a draft to sync to other devices.
  // Store the fingerprint and request ID; the response is already in its draft.
  const key = draftKey(scope, `word-review-request:${target}:${fingerprint}`);
  const previous = snapshot(key);
  if (
    /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u.test(
      previous,
    )
  )
    return { key, requestId: previous };
  const requestId = crypto.randomUUID();
  memory.set(key, requestId);
  try {
    localStorage.setItem(key, requestId);
    memoryOnly.delete(key);
  } catch {
    memoryOnly.add(key);
  }
  return { key, requestId };
}

export function acknowledgeWordReview(intent: WordReviewIntent, epoch: number) {
  if (
    !draftSessionActive ||
    epoch !== draftEpoch ||
    snapshot(intent.key) !== intent.requestId
  )
    return;
  memory.delete(intent.key);
  try {
    localStorage.removeItem(intent.key);
    memoryOnly.delete(intent.key);
  } catch {
    memoryOnly.add(intent.key);
  }
}

export function writeLocalDraft(key: string, text: string) {
  if (!draftSessionActive) return;
  const previous = envelope(snapshot(key));
  suppressed.delete(key);
  put(key, {
    version: 1,
    text,
    at: Date.now(),
    dirty: true,
    remote: previous?.remote ?? remoteBases.get(key),
    conflict: previous?.conflict,
  });
}

export function removeLocalDraft(key: string) {
  const previous = envelope(snapshot(key));
  suppressed.add(key);
  put(key, null);
  if (previous) void clearRemote(key, previous);
}

export function removeTutorDrafts(scope: string, threadId?: string) {
  const taskPrefix = draftKey(scope, "tutor:");
  const keys = new Set([...memory.keys()]);
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k) keys.add(k);
    }
  } catch {}
  for (const k of keys)
    if (k.startsWith(taskPrefix) && (!threadId || k === taskPrefix + threadId))
      removeLocalDraft(k);
}

export function clearLocalDrafts() {
  draftEpoch++;
  for (const key of memory.keys())
    if (key.startsWith(prefix)) memory.delete(key);
  try {
    const keys = Object.keys(localStorage).filter((key) =>
      key.startsWith(prefix),
    );
    for (const key of keys) localStorage.removeItem(key);
  } catch {
    /* A blocked storage area contains no newly persistent drafts. */
  }
  memoryOnly.clear();
  remoteBases.clear();
  suppressed.clear();
  window.dispatchEvent(new CustomEvent(eventName));
}

function parse(value: string) {
  try {
    const draft: unknown = JSON.parse(value);
    if (
      draft &&
      typeof draft === "object" &&
      "version" in draft &&
      draft.version === 1 &&
      "text" in draft &&
      typeof draft.text === "string" &&
      draft.text.length <= 12000
    )
      return draft.text;
  } catch {
    /* A malformed old value is not a learner response. */
  }
  return undefined;
}

export function useDraftText(key: string, fallback = "") {
  const subscribe = useCallback(
    (listener: () => void) => {
      const changed = (event: Event) => {
        const target =
          event instanceof StorageEvent
            ? event.key
            : (event as CustomEvent<string>).detail;
        if (!target || target === key) listener();
      };
      window.addEventListener("storage", changed);
      window.addEventListener(eventName, changed);
      return () => {
        window.removeEventListener("storage", changed);
        window.removeEventListener(eventName, changed);
      };
    },
    [key],
  );
  const get = useCallback(() => snapshot(key), [key]);
  const raw = useSyncExternalStore(subscribe, get, serverSnapshot);
  const [onlineTick, setOnlineTick] = useState(0);
  useEffect(() => {
    const online = () => setOnlineTick((n) => n + 1);
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, []);
  useEffect(() => {
    const target = remoteKey(key);
    if (!target || !draftSessionActive) return;
    const epoch = draftEpoch;
    const initialLocal = envelope(snapshot(key));
    const controller = new AbortController();
    void loadWorkspace(target, controller.signal).then(
      (record) => {
        if (controller.signal.aborted || epoch !== draftEpoch) return;
        const base = {
          revision: record.revision,
          text: remoteText(record.value),
        };
        remoteBases.set(key, base);
        const current = envelope(snapshot(key));
        if (!current) {
          if (base.text !== null && !suppressed.has(key))
            put(key, {
              version: 1,
              text: base.text,
              at: Date.parse(record.updatedAt) || Date.now(),
              remote: base,
              dirty: false,
            });
          return;
        }
        if (base.text === current.text)
          put(key, {
            ...current,
            remote: base,
            dirty: false,
            conflict: undefined,
            localOnly: false,
          });
        else if (
          base.revision === 0 ||
          (!initialLocal && base.text === null) ||
          current.remote?.revision === base.revision ||
          (current.remote && current.remote.text === base.text)
        )
          put(key, {
            ...current,
            remote: base,
            dirty: true,
            conflict: undefined,
            localOnly: false,
          });
        else put(key, { ...current, conflict: base, localOnly: false });
      },
      () => {
        if (!controller.signal.aborted && epoch === draftEpoch) {
          const current = envelope(snapshot(key));
          if (current) put(key, { ...current, localOnly: true });
        }
      },
    );
    return () => controller.abort();
  }, [key, onlineTick]);
  useEffect(() => {
    const current = envelope(raw),
      target = remoteKey(key);
    const epoch = draftEpoch;
    if (!target || !current?.dirty || current.conflict || !current.remote)
      return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      if (!draftSessionActive || epoch !== draftEpoch) return;
      const operation = storeWorkspace(
        target,
        { text: current.text, clientUpdatedAt: current.at },
        current.remote!.revision,
        controller.signal,
      );
      inFlight.set(key, operation);
      void operation
        .then(
          (record) => {
            if (controller.signal.aborted || epoch !== draftEpoch) return;
            const base = { revision: record.revision, text: current.text };
            remoteBases.set(key, base);
            const latest = envelope(snapshot(key));
            if (!latest) return;
            put(key, {
              ...latest,
              remote: base,
              dirty: latest.text !== current.text || latest.at !== current.at,
              conflict: undefined,
              localOnly: false,
            });
          },
          async (error) => {
            if (controller.signal.aborted || epoch !== draftEpoch) return;
            const latest = envelope(snapshot(key));
            if (!latest) return;
            if (error instanceof WorkspaceError && error.status === 409) {
              try {
                const record = await loadWorkspace(target, controller.signal),
                  text = remoteText(record.value);
                if (controller.signal.aborted || epoch !== draftEpoch) return;
                const now = envelope(snapshot(key));
                if (!now) return;
                const base = { revision: record.revision, text };
                remoteBases.set(key, base);
                put(
                  key,
                  text === now.text
                    ? {
                        ...now,
                        remote: base,
                        dirty: false,
                        conflict: undefined,
                        localOnly: false,
                      }
                    : { ...now, conflict: base, localOnly: false },
                );
              } catch {
                if (
                  !controller.signal.aborted &&
                  epoch === draftEpoch &&
                  envelope(snapshot(key))
                )
                  put(key, { ...latest, localOnly: true, dirty: false });
              }
            } else put(key, { ...latest, localOnly: true, dirty: false });
          },
        )
        .finally(() => {
          if (inFlight.get(key) === operation) inFlight.delete(key);
        });
    }, 900);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, raw]);
  const [edited, setEdited] = useState<{
    key: string;
    text: string;
    localOnly: boolean;
  } | null>(null);
  const value =
    edited?.key === key && edited.localOnly
      ? edited.text
      : (parse(raw) ?? fallback);
  function change(text: string, persist = true) {
    setEdited({ key, text, localOnly: !persist });
    if (persist) writeLocalDraft(key, text);
    else removeLocalDraft(key);
  }
  function migrate(nextKey: string) {
    if (nextKey === key) return;
    writeLocalDraft(nextKey, value);
    removeLocalDraft(key);
    setEdited({ key: nextKey, text: value, localOnly: false });
  }
  function discard(targetKey = key) {
    removeLocalDraft(targetKey);
    setEdited({ key: targetKey, text: fallback, localOnly: false });
  }
  function clearSaved() {
    setEdited({ key, text: value, localOnly: true });
    removeLocalDraft(key);
  }
  function reset(text: string) {
    setEdited({ key, text, localOnly: true });
    removeLocalDraft(key);
  }
  const cloud = envelope(raw);
  function keepLocal() {
    const current = envelope(snapshot(key));
    if (!current?.conflict) return;
    remoteBases.set(key, current.conflict);
    put(key, {
      ...current,
      remote: current.conflict,
      conflict: undefined,
      dirty: true,
    });
  }
  function useRemote() {
    const current = envelope(snapshot(key));
    if (!current?.conflict) return;
    const base = current.conflict;
    remoteBases.set(key, base);
    setEdited({ key, text: base.text ?? fallback, localOnly: false });
    put(
      key,
      base.text === null
        ? null
        : {
            version: 1,
            text: base.text,
            at: Date.now(),
            remote: base,
            dirty: false,
          },
    );
  }
  return {
    value,
    change,
    migrate,
    discard,
    clearSaved,
    reset,
    hasDraft: parse(raw) !== undefined,
    cloudConflict: cloud?.conflict,
    localOnly: cloud?.localOnly ?? false,
    keepLocal,
    useRemote,
  };
}
