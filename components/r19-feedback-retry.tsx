"use client";

import { useEffect, useRef, useState } from "react";
import { post } from "@/lib/client-http";
import {
  r19OpenAttemptOutcome,
  type R19OpenAttemptOutcome,
} from "@/lib/r19/attempt-outcome";
import { R19AttemptFeedback } from "./r19-attempt-feedback";

const retryMessage = "Yanıtın kayıtlı. Yorumu yeniden isteyebilirsin.";

function parse(value: unknown, id: number) {
  const result = r19OpenAttemptOutcome.safeParse(value);
  if (
    !result.success ||
    result.data.attemptId !== id ||
    (!result.data.pending && !result.data.feedback)
  )
    throw new Error("Yanıtın yorumu şu anda yüklenemedi.");
  return result.data;
}

export function R19FeedbackRetry({
  attemptId,
  pendingLabel,
  initial,
  onReady,
}: {
  attemptId: number;
  pendingLabel: string;
  initial?: R19OpenAttemptOutcome;
  onReady?: (outcome: R19OpenAttemptOutcome) => void;
}) {
  const active = useRef(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<R19OpenAttemptOutcome | null>(
    initial ?? null,
  );
  const [monitor, setMonitor] = useState<number | null>(
    initial && (!initial.pending || initial.retryable) ? null : 0,
  );

  useEffect(() => {
    if (monitor === null) return;
    const controller = new AbortController();
    const until = Date.now() + 60_000;
    let timer: number;
    let consecutiveFailures = 0;
    const check = async () => {
      try {
        const response = await fetch(
          "/api/r19/practice/open?attemptId=" + attemptId,
          {
            cache: "no-store",
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(8000),
            ]),
          },
        );
        if (!response.ok) {
          if ([400, 401, 403, 404].includes(response.status))
            consecutiveFailures = 1;
          throw new Error("Yorum şu anda yüklenemedi.");
        }
        const outcome = parse(await response.json(), attemptId);
        if (controller.signal.aborted) return;
        consecutiveFailures = 0;
        if (!outcome.pending || outcome.retryable) {
          setResult(outcome);
          setMonitor(null);
          if (!outcome.pending) onReady?.(outcome);
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
        if (++consecutiveFailures >= 2) {
          setNotice(retryMessage);
          setMonitor(null);
          return;
        }
      }
      if (Date.now() >= until) {
        setNotice(retryMessage);
        setMonitor(null);
        return;
      }
      timer = window.setTimeout(check, 1800);
    };
    timer = window.setTimeout(check, 700);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [attemptId, monitor, onReady]);

  async function retry() {
    if (active.current || monitor !== null) return;
    active.current = true;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const outcome = parse(
        await post("/api/r19/practice/open", { retryAttemptId: attemptId }),
        attemptId,
      );
      setResult(outcome);
      if (!outcome.pending) onReady?.(outcome);
      else if (!outcome.retryable) setMonitor(Date.now());
    } catch (failure) {
      setError(
        failure instanceof SyntaxError || failure instanceof TypeError
          ? "Bağlantı kesildi. Yanıtın kayıtlı; yeniden deneyebilirsin."
          : failure instanceof Error
            ? failure.message
            : "Yorum hazırlanamadı. Yeniden deneyebilirsin.",
      );
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  if (result && !result.pending)
    return (
      <div className="r19-feedback-retry" role="status">
        <R19AttemptFeedback result={result} />
      </div>
    );
  return (
    <div className="r19-feedback-retry">
      <p className="muted" role="status">
        {busy
          ? "Yorum yeniden isteniyor."
          : notice || result?.message || pendingLabel}
      </p>
      {monitor === null && (
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => void retry()}
        >
          Yorumu yeniden iste
        </button>
      )}
      {error && (
        <p className="alert danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
