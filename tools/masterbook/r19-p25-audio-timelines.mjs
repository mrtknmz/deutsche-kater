import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { buildNarration, narrationRecipe } from '../../lib/r19/narration.ts';
import { lessonPcm, joinedLessonWav } from '../../lib/audio/lesson-wav.ts';
import { lessonRecordingKey } from '../../lib/audio/lesson-recording-key.ts';
const hash = b => createHash('sha256').update(b).digest('hex');
const corpus = JSON.parse(await readFile('content/r19/corpus.json','utf8'));
const outputs = [], proof = [];
for(const number of [1,2,3,4,5,6,7,8,9,10,11,12,32]) {
  const code = 'R19-T-' + String(number).padStart(3,'0');
  const folder = `artifacts/r19/${number===1||number===32?'P19':number<7?'P20':'P22'}/pilot/`;
  const meta = JSON.parse(await readFile(folder+code+'.json','utf8'));
  const topic = {...corpus.topics.find(t=>t.code===code), diagrams:corpus.diagrams.filter(d=>d.topic_id===corpus.topics.find(t=>t.code===code).id)};
  const parts = buildNarration(topic);
  const planId = hash(JSON.stringify([narrationRecipe,topic.id,topic.body_sha256,parts]));
  assert.equal(planId,meta.planId); assert.equal(lessonRecordingKey(planId).assetId,meta.assetId);
  const mp3 = await readFile(folder+code+'.mp3');
  assert.equal(hash(mp3),meta.mp3Sha256); assert.equal(mp3.length,meta.mp3Bytes);
  assert.equal(parts.length,meta.verifiedParts.length);
  let cursor=0; const chunks=[], cues=[];
  for(let i=0;i<parts.length;i++) {
    const bytes = await readFile(folder+code+'-'+i+'.wav');
    const source = meta.verifiedParts[i];
    if(source.wavSha256) assert.equal(hash(bytes),source.wavSha256);
    if(source.sourceSha256) assert.equal(hash(parts[i].text),source.sourceSha256);
    let pcm;
    if(number===1 || number===32) {
      const before=await readFile('artifacts/r19/P17/pilot/'+code+'-'+i+'.wav');
      const trim=lessonPcm(Uint8Array.from(before).buffer);
      assert.equal(before.length,bytes.length);
      pcm = new Uint8Array(Uint8Array.from(bytes).buffer,trim.byteOffset,trim.byteLength);
    } else pcm=lessonPcm(Uint8Array.from(bytes).buffer);
    chunks.push(pcm); const duration=pcm.byteLength/48000;
    cues.push({index:i,start:cursor,end:cursor+duration,label:parts[i].label,anchors:[...new Set(parts[i].fragments.map(f=>f.anchor))]});
    cursor+=duration+(i<parts.length-1?.19:0);
  }
  assert.ok(Math.abs(cursor-meta.seconds)<.0001);
  const wav=Buffer.from(await joinedLessonWav(chunks).arrayBuffer());
  const encoded=spawnSync('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-i','pipe:0','-map_metadata','-1','-c:a','libmp3lame','-b:a','80k','-f','mp3','pipe:1'],{input:wav,maxBuffer:64*1024*1024});
  assert.equal(encoded.status,0); assert.equal(hash(encoded.stdout),meta.mp3Sha256,'Reconstructed recording must match released bytes');
  outputs.push({topicCode:code,planId,assetId:meta.assetId,mp3Sha256:meta.mp3Sha256,mp3Bytes:mp3.length,seconds:cursor,cues});
  proof.push({code,parts:parts.length,seconds:cursor,sourceAndMp3Verified:true,fullMp3Reconstruction:true});
}
await writeFile('content/r19/audio-timelines.json',JSON.stringify(outputs,null,2)+'\n');
await writeFile('artifacts/r19/P25/audio-timeline-proof.json',JSON.stringify({status:'PASS',recordings:proof},null,2)+'\n');
console.log(JSON.stringify({status:'PASS',recordings:proof.length,parts:proof.reduce((n,r)=>n+r.parts,0)}));
