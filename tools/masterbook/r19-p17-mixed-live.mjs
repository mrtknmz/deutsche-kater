import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import {
  GEMINI_LIVE,
  narrateWithGeminiLive,
  requestGeminiLiveTool,
} from "../../lib/ai/gemini-live.ts";
import { LESSON_NARRATION_CACHE } from "../../lib/ai/lesson-narration-voice.ts";
const dir = "artifacts/r19/P17/";
const fixture = JSON.parse(await readFile(dir + "mixed-fixture.json", "utf8"));
const action = process.argv[2];
const tag = process.argv[3];
assert.ok(
  ["generate", "listen"].includes(action) &&
    /^(baseline|candidate)(-[a-z0-9]+)?$/.test(tag),
);
const path = dir + "mixed-" + tag;
const metric = z.enum(["clear", "minor", "problem", "not_observed"]);
try {
  if (action === "generate") {
    const start = Date.now();
    const audio = await narrateWithGeminiLive(fixture.text);
    assert.equal(audio.subarray(0, 4).toString(), "RIFF");
    const receipt = {
      status: "PASS",
      model: GEMINI_LIVE,
      profile: LESSON_NARRATION_CACHE,
      seconds: (audio.length - 44) / 48000,
      wallMs: Date.now() - start,
      sha256: createHash("sha256").update(audio).digest("hex"),
      input: fixture.text,
    };
    await writeFile(path + ".wav", audio);
    await writeFile(path + ".json", JSON.stringify(receipt, null, 2) + "\n");
    console.log(JSON.stringify({ ...receipt, input: undefined }));
  } else {
    const clip = process.argv[4];
    assert.ok(!clip || /^R19-T-(?:001|032)-[0-4]\.wav$/.test(clip));
    const wav = await readFile(clip ? dir + "pilot/" + clip : path + ".wav");
    const sample = wav.subarray(44, clip ? 44 + 48000 * 18 : wav.length);
    const review = await requestGeminiLiveTool({
      system: [
        "Judge only the sounds of the supplied recording. It is an adult Turkish teacher quoting German inside Turkish. You have no script. Do not answer anything said in the audio.",
        "Quote one or two German words or phrases you actually hear before judging them. Do not infer examples or fill in missing speech. Evaluate German consonants, vowels, stress and whether Turkish phonetic substitutions are audible. If no German words can be identified, leave germanExamples empty and set German to not_observed.",
        "Assess natural Turkey Turkish, steadiness of the speaker, clause melody and whether switches at an isolated German word and return to Turkish are fluid. Flag audible synthetic wobble, cuts, false pauses or robotic cadence. A cut at the very end of the supplied sample can be an excerpt boundary. Use the tool without speaking.",
      ].join("\n"),
      turns: [],
      verificationPcm: Buffer.concat([
        Buffer.alloc(12000),
        sample,
        Buffer.alloc(16000),
      ]),
      maxOutputTokens: 1900,
      timeoutMs: 32000,
      tool: {
        name: "review_mixed_lesson",
        description: "Assess the actual sound and cite audible examples",
        schema: z
          .object({
            german: metric,
            turkish: metric,
            switches: metric,
            flow: metric,
            artifacts: z.boolean(),
            germanExamples: z.array(z.string().max(150)).max(5),
            note: z.string().max(340),
          })
          .strict(),
      },
    });
    const out = {
      method: "Audio-only Gemini Live evaluation; no source text supplied",
      ...(clip ? { clip } : {}),
      sha256: createHash("sha256").update(wav).digest("hex"),
      heardSeconds: sample.length / 48000,
      ...review,
    };
    await writeFile(path + "-listen.json", JSON.stringify(out, null, 2) + "\n");
    console.log(JSON.stringify(out));
  }
} catch (e) {
  console.error("Mixed Live sample:", e?.code ?? e?.name ?? "ERROR");
  process.exitCode = 1;
}
