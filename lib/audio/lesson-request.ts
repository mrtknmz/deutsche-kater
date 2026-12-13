import {
  audioCue,
  audioSection,
  type AudioCue,
  type AudioSection,
} from "./lesson-timeline";
export type RequestKey = {
  editionId: string;
  topicCode: string;
  planId: string;
};
type Playback = {
  audioUrl: string;
  mimeType: "audio/mpeg" | "audio/wav";
  cues?: AudioCue[];
};
export const lessonAudioFallback =
  "Dersin sesi şu anda hazırlanamadı. Yeniden deneyebilirsin.";

function pause(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, 700);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
}

export async function requestLessonTrack(
  key: RequestKey,
  signal: AbortSignal,
  part?: number,
  onRetry?: () => void,
): Promise<Playback | { partCount: number; sections: AudioSection[] }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted();
    const res = await fetch("/api/r19/narration", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...key, part }),
      signal,
    });
    const data: unknown = await res.json();
    if (!data || typeof data !== "object") throw Error(lessonAudioFallback);
    if (!res.ok) {
      const retryable =
        attempt === 0 &&
        part !== undefined &&
        ((res.status === 422 &&
          "code" in data &&
          data.code === "AUDIO_TEXT_MISMATCH") ||
          res.status === 503 ||
          res.status === 502);
      if (retryable) {
        onRetry?.();
        await pause(signal);
        continue;
      }
      throw Error(
        "error" in data && typeof data.error === "string"
          ? data.error
          : lessonAudioFallback,
      );
    }
    if (
      "audioUrl" in data &&
      typeof data.audioUrl === "string" &&
      "mimeType" in data &&
      (data.mimeType === "audio/wav" || data.mimeType === "audio/mpeg")
    )
      return {
        audioUrl: data.audioUrl,
        mimeType: data.mimeType,
        cues: "cues" in data ? audioCue.array().parse(data.cues) : undefined,
      };
    if (
      "partCount" in data &&
      typeof data.partCount === "number" &&
      Number.isInteger(data.partCount) &&
      data.partCount >= 1 &&
      data.partCount <= 512
    )
      return {
        partCount: data.partCount,
        sections:
          "sections" in data ? audioSection.array().parse(data.sections) : [],
      };
    throw Error(lessonAudioFallback);
  }
  throw Error(lessonAudioFallback);
}
