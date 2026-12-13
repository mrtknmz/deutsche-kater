const minSeconds = 3;

export function usefulLessonPosition(
  time: number,
  duration: number,
): number | null {
  if (
    !Number.isFinite(time) ||
    !Number.isFinite(duration) ||
    time < minSeconds ||
    duration - time < minSeconds
  )
    return null;
  return Math.floor(time * 10) / 10;
}

export function readLessonPosition(key: string): number | null {
  try {
    const item = window.localStorage.getItem(key);
    if (!item || !/^\d{1,6}(?:\.\d)?$/u.test(item)) return null;
    const position = Number(item);
    return position >= minSeconds ? position : null;
  } catch {
    return null;
  }
}

export function writeLessonPosition(key: string, value: number | null) {
  try {
    if (!window.localStorage.getItem("dk:r19:offline-scope")) return;
    window.localStorage.setItem(key + ":updated", String(Date.now()));
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, String(value));
  } catch {
    // Playback remains available when browser storage is disabled.
  }
}

export function lessonTimeLabel(value: number) {
  const seconds = Math.floor(value);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

export function lessonPositionUpdatedAt(key: string) {
  try {
    const value = Number(window.localStorage.getItem(key + ":updated"));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}
