export function lessonR2Origin() {
  return /^[a-f0-9]{64}$/.test(process.env.DK_RECORDING_SIGNING_KEY ?? "")
    ? "https://deutscher-kater-recordings.mrtknmz09.workers.dev"
    : null;
}
