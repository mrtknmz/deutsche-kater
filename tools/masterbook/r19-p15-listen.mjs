import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import { requestGeminiLiveTool } from "../../lib/ai/gemini-live.ts";

const folder = "artifacts/r19/P15/pilot/";
const metric = z.enum(["clear", "minor", "problem", "not_observed"]);
const schema = z.object({
  turkish: metric,
  german: metric,
  languageSwitch: metric,
  naturalPhrasing: metric,
  audibleArtifacts: z.boolean(),
  observations: z.array(z.string().max(170)).max(4),
}).strict();
const files = ["R19-T-001-0","R19-T-001-2","R19-T-032-0"];
const results = await Promise.allSettled(files.map(async sample => {
 const wav = await readFile(folder+sample+".wav");
 const heard = await requestGeminiLiveTool({
  system: [
   "Listen only to this real audio. It is German teaching material for adult Turkish speakers. You do not have the script.",
   "Assess standard Turkey Turkish and standard High German separately. Report natural or abrupt changes between languages, pace and stress, and any mechanical, clipped or duplicated sound.",
   "Say clear if consistently successful, minor for occasional perceptible roughness, problem for a concrete repeated or serious issue, not_observed if absent. Base observations only on the sound. Use review_audio without speaking.",
  ].join("\n"),
  turns: [],
  verificationPcm: wav.subarray(44),
  maxOutputTokens: 1200,
  timeoutMs: 36000,
  tool: {name:"review_audio",description:"Describe audible Turkish, German, phrasing and joins in the sample",schema},
 });
 return { sample, sha256:createHash("sha256").update(wav).digest("hex"), ...heard };
}));
const findings=results.map((r,i)=>r.status==="fulfilled"?r.value:{sample:files[i],error:r.reason?.code??r.reason?.name??"ERROR"});
const pass=findings.every(f=>!("error" in f)&&!f.audibleArtifacts&&!Object.values(f).includes("problem")&&f.turkish!=="not_observed"&&f.german!=="not_observed");
const report={status:pass?"PASS":"REVIEW",method:"Audio-only Gemini Live sample review; subjective, not human review",findings};
await writeFile(folder+"prosody.json",JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify(report));
