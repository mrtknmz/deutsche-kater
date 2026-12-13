import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { z } from "zod";
import { requestGeminiLiveTool } from "../../lib/ai/gemini-live.ts";

const folder = "artifacts/r19/P12/";
const warmup = process.argv.includes("--audio-warmup");
const receipt = JSON.parse(
  await readFile(
    folder + (warmup ? "audio-warmup.json" : "preview-acceptance.json"),
    "utf8",
  ),
);
assert.equal(receipt.status, "PASS");
assert.equal(receipt.voiceCache, "r19-narration-v2");
const outcome = z.enum(["clear", "minor", "problem", "not_observed"]);
const rubric = z
  .object({
    turkishPronunciation: outcome,
    germanPronunciation: outcome,
    commaPhrasing: outcome,
    sentenceMelody: outcome,
    teachingEmphasis: outcome,
    clippedWords: z.boolean(),
    observations: z.array(z.string().max(160)).max(5),
  })
  .strict();
const source = [
  { code: "R19-T-001", part: 2 },
  { code: "R19-T-032", part: 3 },
];
const results = await Promise.allSettled(
  source.map(async ({ code, part }) => {
    const wav = await readFile("tmp/p12-prosody/" + code + ".wav");
    const sha = createHash("sha256").update(wav).digest("hex");
    const recorded = receipt.live.find(
      (item) => item.code === code && item.part === part,
    );
    assert.equal(
      sha,
      recorded?.wavSha256,
      "Review must use the actual Preview bytes",
    );
    const details = await requestGeminiLiveTool({
      system: [
        "Evaluate the actual sound of this German lesson for Turkish speakers. You are given audio only. Do not assume it matches a written text.",
        "Listen for standard Turkey Turkish and standard German vowel, stress and consonant sounds, natural switching between languages, short phrasing pauses within sentences versus longer sentence boundaries, and meaningful emphasis. Notice whether question and statement contours sound natural.",
        "Use clear for generally successful, minor for occasional roughness that remains intelligible, problem for a concrete noticeable issue, and not_observed when the clip does not let you judge. Report clipped words separately. Give concise audible observations without guessing or quoting the whole lesson. Return via review_audio.",
      ].join("\n"),
      turns: [],
      verificationPcm: wav.subarray(44),
      maxOutputTokens: 1150,
      timeoutMs: 35000,
      tool: {
        name: "review_audio",
        description:
          "Record observations from the actual Turkish and German speech",
        schema: rubric,
      },
    });
    return { code, part, sha256: sha, ...details };
  }),
);
const failed = results.flatMap((result, i) =>
  result.status === "rejected"
    ? [
        {
          code: source[i].code,
          error: result.reason.code ?? result.reason.name ?? "ERROR",
        },
      ]
    : [],
);
const findings = results.flatMap((result) =>
  result.status === "fulfilled" ? [result.value] : [],
);
const clear =
  findings.length === source.length &&
  findings.every(
    (item) =>
      !item.clippedWords &&
      !Object.values(item).includes("problem") &&
      ["clear", "minor"].includes(item.turkishPronunciation) &&
      ["clear", "minor"].includes(item.germanPronunciation) &&
      ["clear", "minor"].includes(item.commaPhrasing),
  );
const report = {
  status: clear ? "PASS" : "REVIEW",
  scope:
    "Audio-only Gemini Live review of two Preview samples; not an exhaustive or human review",
  deployment: receipt.deployment,
  findings,
  failed,
};
await writeFile(
  folder + "prosody-review.json",
  JSON.stringify(report, null, 2) + "\n",
);
console.log(JSON.stringify(report));
