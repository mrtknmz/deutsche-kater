export const offlinePartBytes = 2 * 1024 * 1024;
export const maxOfflineAudioBytes = 32 * 1024 * 1024;

export function offlineRecordingRange(header: string, total: number) {
  const match = /^bytes=(\d{1,8})-(\d{1,8})$/u.exec(header);
  if (!match) return null;
  const start = Number(match[1]),
    end = Number(match[2]);
  if (
    start < 0 ||
    end < start ||
    end >= total ||
    end - start + 1 > offlinePartBytes
  )
    return null;
  return {
    start,
    end,
    size: end - start + 1,
    header: `bytes=${start}-${end}`,
    contentRange: `bytes ${start}-${end}/${total}`,
  };
}

export function isGuidedOfflineChunk(
  response: Pick<Response, "status" | "headers">,
  range: NonNullable<ReturnType<typeof offlineRecordingRange>>,
) {
  return (
    response.status === 206 &&
    response.headers.get("content-type") === "audio/mpeg" &&
    response.headers.get("content-range") === range.contentRange &&
    Number(response.headers.get("content-length")) === range.size
  );
}
