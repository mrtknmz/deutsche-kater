import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { randomBytes, createHash } from "node:crypto";

// Use the installed Wrangler runtime, without adding a product dependency.
const modulePath = process.argv
  .find((arg) => arg.startsWith("--miniflare="))
  ?.split("=")[1];
if (!modulePath)
  throw new Error("Supply --miniflare=<installed Miniflare entrypoint>");
const { Miniflare, convertV4MiniflareOptions } = await import(
  pathToFileURL(resolve(modulePath)).href
);
const source = await readFile("cloudflare-pages/_worker.js", "utf8");
const origin = "https://deutscher-kater.pages.dev";
const results = [];
const secret = randomBytes(32).toString("hex");
const upstream = `
export default {async fetch(request, env) {
  if(request.headers.get('x-dk-proxy-token')!==env.TEST_SECRET || request.headers.get('x-dk-public-origin')!=='${origin}') return new Response('denied',{status:403});
  const path=new URL(request.url).pathname;
  if(path==='/redirect') return new Response(null,{status:307,headers:{location:'https://deutscher-kater.vercel.app/login?denied=1'}});
  if(path==='/cookies') {
    const headers=new Headers();
    headers.append('Set-Cookie','sb-one=a; Path=/; Secure; HttpOnly; SameSite=Lax');
    headers.append('Set-Cookie','sb-two=b; Domain=deutscher-kater.vercel.app; Path=/; Secure; HttpOnly; SameSite=Lax');
    return new Response('ok',{headers});
  }
  if(path==='/audio') return new Response(new Uint8Array([0,1,2,127,128,254,255]),{headers:{'Content-Type':'audio/wav'}});
  if(path==='/stream') {
    const encoder=new TextEncoder();
    return new Response(new ReadableStream({async start(controller){
      controller.enqueue(encoder.encode('{"type":"text","text":"Çekimli fiil ikinci konumdadır."}\\n'));
      await new Promise(resolve=>setTimeout(resolve,150));
      controller.enqueue(encoder.encode('{"type":"done"}\\n'));controller.close();
    }}),{headers:{'Content-Type':'application/x-ndjson','Vary':'RSC, Next-Router-State-Tree'}});
  }
  return Response.json({url:request.url,method:request.method,body:await request.text(),cookie:request.headers.get('cookie'),origin:request.headers.get('origin'),rsc:request.headers.get('rsc')});
}};`;
const mf = new Miniflare(
  convertV4MiniflareOptions({
    workers: [
      {
        name: "gateway",
        modules: true,
        script: source,
        compatibilityDate: "2026-11-01",
        bindings: { DK_PROXY_SHARED_SECRET: secret },
        outboundService: "upstream",
      },
      {
        name: "upstream",
        modules: true,
        script: upstream,
        compatibilityDate: "2026-11-01",
        bindings: { TEST_SECRET: secret },
      },
    ],
  }),
);
async function check(name, action) {
  await action();
  results.push({ name, status: "PASS" });
}
try {
  await mf.ready;
  await check(
    "POST body, original Origin and host-only Auth cookie survive the actual Worker runtime",
    async () => {
      const body = JSON.stringify({
        message: "Türkçe açıklama ve Almanca örnek: Grüße, Fuß.",
      });
      const response = await mf.dispatchFetch(
        origin + "/api/tutor?request=synthetic",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: origin,
            Cookie: "sb-test=session",
            RSC: "1",
          },
          body,
        },
      );
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.equal(
        data.url,
        "https://deutscher-kater.vercel.app/api/tutor?request=synthetic",
      );
      assert.equal(data.body, body);
      assert.equal(data.cookie, "sb-test=session");
      assert.equal(data.origin, origin);
      assert.equal(data.rsc, "1");
    },
  );
  await check(
    "Login redirects remain on Pages and are not followed with Auth cookies",
    async () => {
      const response = await mf.dispatchFetch(origin + "/redirect", {
        redirect: "manual",
      });
      assert.equal(response.status, 307);
      assert.equal(
        response.headers.get("location"),
        origin + "/login?denied=1",
      );
    },
  );
  await check(
    "Separate Auth cookies and all security attributes are preserved",
    async () => {
      const response = await mf.dispatchFetch(origin + "/cookies");
      const values = response.headers.getSetCookie();
      assert.equal(values.length, 2);
      for (const value of values) {
        assert.match(value, /HttpOnly/);
        assert.match(value, /Secure/);
        assert.match(value, /SameSite=Lax/);
      }
      assert.match(values[1], /Domain=deutscher-kater.pages.dev/);
    },
  );
  await check(
    "NDJSON arrives before completion, keeps UTF-8 text and RSC Vary, and cannot be cached",
    async () => {
      const response = await mf.dispatchFetch(origin + "/stream");
      assert.equal(response.status, 200);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const first = decoder.decode((await reader.read()).value, {
        stream: true,
      });
      assert.match(first, /Çekimli fiil/);
      assert.ok(!first.includes('"done"'));
      let rest = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        rest += decoder.decode(value, { stream: true });
      }
      assert.match(rest, /"done"/);
      assert.match(response.headers.get("cache-control"), /no-store/);
      assert.match(response.headers.get("vary"), /RSC/);
      assert.match(response.headers.get("vary"), /Cookie/);
    },
  );
  await check("Binary source audio bytes are unchanged", async () => {
    const response = await mf.dispatchFetch(origin + "/audio");
    assert.equal(response.headers.get("content-type"), "audio/wav");
    assert.deepEqual(
      [...new Uint8Array(await response.arrayBuffer())],
      [0, 1, 2, 127, 128, 254, 255],
    );
  });
  await check(
    "A path starting with two slashes cannot change the fixed backend",
    async () => {
      const response = await mf.dispatchFetch(origin + "//attacker.test/path");
      const data = await response.json();
      assert.equal(
        new URL(data.url).origin,
        "https://deutscher-kater.vercel.app",
      );
    },
  );
  await mkdir("artifacts/r19/P6", { recursive: true });
  const receipt = {
    status: "PASS",
    runtime:
      "Actual installed workerd via Miniflare; isolated synthetic upstream",
    scope:
      "Transport only. Not hosted Pages, Next, Supabase Auth or live-provider acceptance.",
    worker_sha256: createHash("sha256").update(source).digest("hex"),
    checks: results,
    network_provider_calls: 0,
  };
  await writeFile(
    "artifacts/r19/P6/pages_runtime_receipt.json",
    JSON.stringify(receipt, null, 2) + "\n",
  );
  console.log(JSON.stringify({ status: "PASS", checks: results.length }));
} finally {
  await mf.dispose();
}
