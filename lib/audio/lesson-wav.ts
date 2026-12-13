/** The validated Live PCM format. All units here are little-endian mono 24 kHz. */
const hz = 24000;
const bytesPerSecond = hz * 2;
const headerSize = 44;
const chunkGap = new Uint8Array(Math.round(0.19 * bytesPerSecond));
const maxTrackBytes = 160 * 1024 * 1024;

function invalid() {
  return new Error("Ders kaydı yüklenemedi.");
}

export function lessonPcm(file: ArrayBuffer) {
  if (file.byteLength < headerSize + 2) throw invalid();
  const view = new DataView(file);
  const dataBytes = file.byteLength - headerSize;
  if (
    view.getUint32(0) !== 0x52494646 ||
    view.getUint32(8) !== 0x57415645 ||
    view.getUint32(12) !== 0x666d7420 ||
    view.getUint32(16, true) !== 16 ||
    view.getUint16(20, true) !== 1 ||
    view.getUint16(22, true) !== 1 ||
    view.getUint32(24, true) !== hz ||
    view.getUint16(34, true) !== 16 ||
    view.getUint32(36) !== 0x64617461 ||
    view.getUint32(40, true) !== dataBytes ||
    view.getUint32(4, true) !== file.byteLength - 8 ||
    dataBytes % 2
  )
    throw invalid();
  // Only remove low-level leading and trailing padding. Retain a small margin
  // before and after speech so quiet consonants are not cut at a join.
  const samples = new Int16Array(file, headerSize);
  const maxEdge = Math.min(Math.floor(samples.length / 3), hz);
  let start = 0;
  let end = samples.length;
  while (start < maxEdge && Math.abs(samples[start]!) < 72) start++;
  while (samples.length - end < maxEdge && Math.abs(samples[end - 1]!) < 72)
    end--;
  start = Math.max(0, start - Math.round(hz * 0.055));
  end = Math.min(samples.length, end + Math.round(hz * 0.08));
  return new Uint8Array(file, headerSize + start * 2, (end - start) * 2);
}

export function joinedLessonWav(chunks: Uint8Array<ArrayBuffer>[]) {
  if (!chunks.length) throw invalid();
  const dataBytes =
    chunks.reduce((n, part) => n + part.byteLength, 0) +
    (chunks.length - 1) * chunkGap.length;
  if (dataBytes > maxTrackBytes) throw invalid();
  const header = new ArrayBuffer(headerSize);
  const v = new DataView(header);
  v.setUint32(0, 0x52494646);
  v.setUint32(4, dataBytes + 36, true);
  v.setUint32(8, 0x57415645);
  v.setUint32(12, 0x666d7420);
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, hz, true);
  v.setUint32(28, bytesPerSecond, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  v.setUint32(36, 0x64617461);
  v.setUint32(40, dataBytes, true);
  const parts: BlobPart[] = [header];
  chunks.forEach((part, index) => {
    if (index) parts.push(chunkGap);
    parts.push(part);
  });
  return new Blob(parts, { type: "audio/wav" });
}
