import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { buildNarration, narrationRecipe } from "../../lib/r19/narration.ts";
import { lessonPcm, joinedLessonWav } from "../../lib/audio/lesson-wav.ts";
import { lessonRecordingKey } from "../../lib/audio/lesson-recording-key.ts";
import { LESSON_NARRATION_CACHE } from "../../lib/ai/lesson-narration-voice.ts";
import {
  GEMINI_LIVE,
  GEMINI_READER_VOICE,
  narrateWithGeminiLive,
} from "../../lib/ai/gemini-live.ts";

const code = process.argv[2] ?? "R19-T-001";
assert.match(code, /^R19-T-[0-9]{3}$/);
const release = process.argv[3] ?? "P17";
assert.match(release, /^P[0-9]{2,3}$/);
const folder = "artifacts/r19/" + release + "/pilot";
await mkdir(folder, { recursive: true });
const corpus = JSON.parse(await readFile("content/r19/corpus.json", "utf8"));
const source = corpus.topics.find((topic) => topic.code === code);
assert.ok(source);
const topic = {
  ...source,
  diagrams: corpus.diagrams.filter((item) => item.topic_id === source.id),
};
const parts = buildNarration(topic);
assert.ok(parts.length);
const planId = createHash("sha256")
  .update(JSON.stringify([narrationRecipe, topic.id, topic.body_sha256, parts]))
  .digest("hex");
const { path, assetId } = lessonRecordingKey(planId);
const chunks = [];
const wavs = [];
let cursor = 0;
const stop = new AbortController();
try {
  await Promise.all(
    Array.from({ length: Math.min(2, parts.length) }, async () => {
      while (cursor < parts.length && !stop.signal.aborted) {
        const index = cursor++;
        const started = performance.now();
        try {
          const wav = await narrateWithGeminiLive(
            parts[index].text,
            stop.signal,
          );
          const pcm = lessonPcm(Uint8Array.from(wav).buffer);
          chunks[index] = pcm;
          wavs[index] = {
            index,
            sourceChars: parts[index].text.length,
            seconds: Math.round(pcm.length / 48000),
            wallMs: Math.round(performance.now() - started),
          };
          await writeFile(folder + "/" + code + "-" + index + ".wav", wav);
          console.log(JSON.stringify(wavs[index]));
        } catch (err) {
          console.error(
            JSON.stringify({ index, code: err?.code ?? err?.name ?? "ERROR" }),
          );
          stop.abort();
          throw err;
        }
      }
    }),
  );
  assert.equal(chunks.filter(Boolean).length, parts.length);
  const wav = Buffer.from(await joinedLessonWav(chunks).arrayBuffer());
  const mp3 = spawnSync(
    "ffmpeg",
    [
      "-nostdin",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      "pipe:0",
      "-map_metadata",
      "-1",
      "-c:a",
      "libmp3lame",
      "-b:a",
      "80k",
      "-f",
      "mp3",
      "pipe:1",
    ],
    { input: wav, maxBuffer: 64 * 1024 * 1024 },
  );
  assert.equal(mp3.status, 0, "MP3 encoder failed");
  assert.ok(mp3.stdout.length > 100);
  await writeFile(folder + "/" + code + ".mp3", mp3.stdout);
  const report = {
    status: "PASS",
    code,
    planId,
    assetId,
    path,
    model: GEMINI_LIVE,
    voice: GEMINI_READER_VOICE,
    profile: LESSON_NARRATION_CACHE,
    titleSpoken: false,
    verifiedParts: wavs,
    seconds: (wav.length - 44) / 48000,
    mp3Bytes: mp3.stdout.length,
    mp3Sha256: createHash("sha256").update(mp3.stdout).digest("hex"),
  };
  await writeFile(
    folder + "/" + code + ".json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report));
} catch (error) {
  console.error(
    JSON.stringify({
      status: "FAIL",
      code,
      providerError: error?.code ?? error?.name ?? "ERROR",
    }),
  );
  process.exitCode = 1;
}
