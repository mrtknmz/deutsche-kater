import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { previewSession } from "./r19-hosted-session.mjs";

const dir="artifacts/r19/P15/";
const inspect=JSON.parse(await readFile(dir+"preview_inspect.json","utf8"));
const {edition_id:edition}=JSON.parse(await readFile("content/r19/release.json","utf8"));
assert.equal(inspect.readyState,"READY");
assert.equal(inspect.target,"preview");
assert.match(inspect.url,/^deutscher-kater-[a-z0-9-]+-mert-ks-projects\.vercel\.app$/);
const origin="https://"+inspect.url;
const binding="https://ivhuyfuzatwaptukcuck.supabase.co";
const login=await fetch(origin+"/login",{redirect:"manual",signal:AbortSignal.timeout(20000)});
assert.equal(login.status,200);
assert.ok(login.headers.get("content-security-policy")?.includes(binding));
const wave=await fetch(origin+"/login-dalga-boyu.svg",{redirect:"manual",signal:AbortSignal.timeout(15000)});
assert.equal(wave.status,200);
assert.match(wave.headers.get("content-type")??"",/image\/svg/);
assert.match(await wave.text(),/<svg .*stroke="#ffcc00"/s);

const report={status:"RUNNING",deployment:inspect.id,login:[],recordings:[],tutor:{}};
const browser=await chromium.launch({executablePath:"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",args:["--mute-audio"]});
const user=await previewSession();
const cleanUser=await previewSession("kardelen");
const marker="P15 doğrulama konuşması";
const artifact=JSON.parse(await readFile(dir+"pilot/R19-T-001.json","utf8"));
const mp3=await readFile(dir+"pilot/R19-T-001.mp3");
const bucket=user.admin.storage.from("audio-private");
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
let fixture;
try {
 assert.equal(sha(mp3),artifact.mp3Sha256);
 if (!(await bucket.exists(artifact.path)).data){
  const upload=await bucket.upload(artifact.path,mp3,{contentType:"audio/mpeg",cacheControl:"3600",upsert:false});
  assert.equal(upload.error,null,"Private recording upload failed");
 }
 const signed=await bucket.createSignedUrl(artifact.path,60);
 assert.ok(signed.data?.signedUrl);
 const file=await fetch(signed.data.signedUrl,{signal:AbortSignal.timeout(15000)});
 assert.equal(file.status,200);
 assert.equal(sha(Buffer.from(await file.arrayBuffer())),artifact.mp3Sha256);
 const publicFile=await fetch(binding+"/storage/v1/object/public/audio-private/"+artifact.path,{signal:AbortSignal.timeout(15000)});
 assert.notEqual(publicFile.status,200);

 const guest=await browser.newContext({viewport:{width:1440,height:900},colorScheme:"dark"});
 const entry=await guest.newPage();
 for (const [width,height] of [[1440,900],[390,780],[320,690]]){
  await entry.setViewportSize({width,height});
  await entry.goto(origin+"/login");
  await expect(entry.getByRole("heading",{name:"Giriş yap",exact:true})).toBeVisible();
  await expect(entry.getByRole("img",{name:"Deutscher Kater",exact:true})).toBeVisible();
  const bounds=await entry.evaluate(()=>{
   const main=document.querySelector("main");
   const art=main.querySelector("div[aria-hidden=true]");
   const b=art.getBoundingClientRect(), f=main.querySelector("form").getBoundingClientRect();
   return {art:[b.right,b.bottom],form:[f.left,f.right,f.top,f.bottom],scroll:document.documentElement.scrollWidth,svg:getComputedStyle(art,"::before").backgroundImage};
  });
  assert.ok(bounds.svg.includes("login-dalga-boyu.svg")&&bounds.scroll===width);
  if(width>730) assert.ok(bounds.art[0]<bounds.form[0]);
  else assert.ok(bounds.art[1]<bounds.form[2]);
  assert.ok(bounds.form[3]<=height);
  report.login.push({width,flagArt:true,form:width>730?"right":"single-column"});
  if(width!==320) await entry.screenshot({path:dir+"login-"+width+".png"});
 }
 await guest.close();

 async function sessionContext(s,width=390){
  const context=await browser.newContext({viewport:{width,height:850},reducedMotion:"reduce",colorScheme:"dark"});
  await context.addCookies(s.cookies().map(({name,value})=>({name,value,url:origin+"/",httpOnly:true,secure:true,sameSite:"Lax"})));
  return context;
 }
 const context=await sessionContext(user);
 const lesson=await context.newPage();
 for(const [code,ready] of [["R19-T-001",true],["R19-T-032",false]]){
  const calls=[];
  const watch=r=>{
   if(new URL(r.url()).pathname==="/api/r19/narration"&&r.method()==="POST") {
    const body=r.postDataJSON();
    assert.ok(!("text" in body));
    calls.push(body.part??"whole");
   }
  };
  lesson.on("request",watch);
  await lesson.goto(origin+"/learn/"+code);
  const button=lesson.getByRole("button",{name:"Dersi dinle",exact:true});
  await expect(button).toBeVisible();
  assert.equal(calls.length,0);
  await button.click();
  const audio=lesson.getByLabel("Sesli ders oynatıcısı",{exact:true});
  await expect(audio).toBeVisible({timeout:130000});
  await lesson.waitForFunction(()=>{const a=document.querySelector(".r19-narration audio");return a&&Number.isFinite(a.duration)&&a.duration>60;},{},{timeout:20000});
  const playback=await audio.evaluate(a=>({duration:a.duration,prepared:!a.currentSrc.startsWith("blob:"),controls:a.controls}));
  assert.equal(playback.prepared,ready);
  assert.equal(playback.controls,true);
  assert.equal(await lesson.getByLabel("Dinleme kısmı").count(),0);
  assert.equal(calls[0],"whole");
  if(ready) assert.equal(calls.length,1);
  else assert.ok(calls.length>2&&new Set(calls).size===calls.length);
  await lesson.locator(".r19-narration-speed select").selectOption("0.8");
  assert.equal(await audio.evaluate(a=>a.playbackRate),0.8);
  await lesson.screenshot({path:dir+"narration-"+code+".png"});
  await lesson.getByRole("button",{name:"Sesli dersi kapat",exact:true}).click();
  await expect(button).toBeFocused();
  report.recordings.push({code,source:ready?"private-mp3":"one-assembled-wav",durationSeconds:Math.round(playback.duration),requests:calls.length});
  console.log("Narration passed",code,Math.round(playback.duration));
  lesson.off("request",watch);
 }
 await context.close();

 const prior=await user.admin.from("tutor_threads").select("id,user_id").eq("material_edition_id",edition);
 assert.equal(prior.error,null);
 assert.equal(prior.data.filter(row=>row.user_id===cleanUser.userId).length,0,"Will not clear a test account with existing history");
 const created=await user.admin.rpc("r19_begin_tutor_turn",{
  p_user_id:cleanUser.userId,p_edition_id:edition,p_thread_id:null,p_request_id:randomUUID(),p_message:marker,p_topic_code:null,p_source_refs:[],
 });
 assert.equal(created.error,null,"Preview fixture insert");
 fixture=created.data;
 assert.ok(fixture);
 const tutorContext=await sessionContext(cleanUser);
 const tutor=await tutorContext.newPage();
 for(const width of [390,1440]){
  await tutor.setViewportSize({width,height:850});
  await tutor.goto(origin+"/tutor?topic=R19-T-001");
  await expect(tutor.getByText(marker,{exact:true})).toBeVisible();
  await expect(tutor.getByRole("button",{name:"Sohbet geçmişini temizle",exact:true})).toBeVisible();
  assert.equal(await tutor.evaluate(()=>document.documentElement.scrollWidth),width);
  await tutor.screenshot({path:dir+"tutor-"+width+".png"});
 }
 const open=tutor.getByRole("button",{name:"Sohbet geçmişini temizle",exact:true});
 await open.click();
 const dialog=tutor.getByRole("dialog",{name:"Sohbet geçmişi silinsin mi?"});
 await expect(dialog).toBeVisible();
 await dialog.getByRole("button",{name:"Vazgeç",exact:true}).click();
 await expect(tutor.getByText(marker,{exact:true})).toBeVisible();
 await open.click();
 const request=tutor.waitForResponse(r=>r.url()===origin+"/api/tutor/history"&&r.request().method()==="DELETE");
 await dialog.getByRole("button",{name:"Geçmişi temizle",exact:true}).click();
 const deleted=await request;
 assert.equal(deleted.status(),200,JSON.stringify(await deleted.json()));
 await expect(tutor.getByText("Sohbet geçmişi temizlendi.",{exact:true})).toBeVisible();
 await tutor.reload();
 await expect(tutor.getByText(marker,{exact:true})).toHaveCount(0);
 const after=await user.admin.from("tutor_threads").select("id,user_id").eq("material_edition_id",edition);
 assert.equal(after.error,null);
 assert.deepEqual(after.data.map(r=>r.id).sort(),prior.data.map(r=>r.id).sort());
 const cascade=await user.admin.from("tutor_messages").select("id",{head:true,count:"exact"}).eq("thread_id",fixture);
 assert.equal(cascade.count,0);
 report.tutor={mobileAndDesktop:true,cancelPreservedHistory:true,fixtureDeleted:true,messagesCascaded:true,otherThreadsPreserved:true};
 const anonymous=await fetch(origin+"/api/tutor/history",{method:"DELETE",headers:{origin,"content-type":"application/json"},body:JSON.stringify({editionId:edition,confirm:true})});
 assert.equal(anonymous.status,401);
 await tutorContext.close();
 report.status="PASS";
 await writeFile(dir+"preview-acceptance.json",JSON.stringify(report,null,2)+"\n");
 console.log(JSON.stringify(report));
}finally{
 if(fixture) await user.admin.from("tutor_threads").delete().eq("id",fixture).eq("user_id",cleanUser.userId);
 await browser.close();
 await Promise.allSettled([user.signOut(),cleanUser.signOut()]);
}
