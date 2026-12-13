const pathPattern = /^\/r19\/([a-f0-9]{64})\.mp3$/;
const objectPrefix = "tts/r19-lesson-mp3-v1/";
const encode = new TextEncoder();
const privateHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

function bytes(hex) {
  return Uint8Array.from(hex.match(/../g), (pair) => Number.parseInt(pair, 16));
}

async function authorized(url, id, secret) {
  const expires = url.searchParams.get("expires") ?? "";
  const signature = url.searchParams.get("sig") ?? "";
  if (
    url.searchParams.size !== 2 ||
    !/^\d{10}$/.test(expires) ||
    !/^[a-f0-9]{64}$/.test(signature) ||
    !/^[a-f0-9]{64}$/.test(secret ?? "")
  )
    return false;
  const now = Math.floor(Date.now() / 1000);
  if (Number(expires) <= now || Number(expires) > now + 3660) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    bytes(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    key,
    bytes(signature),
    encode.encode("dk-lesson-v1\n" + id + "\n" + expires),
  );
}

function rangeOf(value, size) {
  const match = /^bytes=(\d{0,12})-(\d{0,12})$/.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  if (!match[1]) {
    const suffix = Math.min(Number(match[2]), size);
    return suffix ? { offset: size - suffix, length: suffix } : null;
  }
  const offset = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return offset <= end && offset < size
    ? { offset, length: end - offset + 1 }
    : null;
}

function headersFor(object, length) {
  return new Headers({
    ...privateHeaders,
    "Content-Type": "audio/mpeg",
    "Accept-Ranges": "bytes",
    "Content-Length": String(length),
    "X-Recording-Bytes": String(length),
    ETag: object.httpEtag,
  });
}
const isRecording = (object) =>
  object?.size > 0 && object.httpMetadata?.contentType === "audio/mpeg";
const deny = (status, extra = {}) =>
  new Response(null, { status, headers: { ...privateHeaders, ...extra } });

const worker = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const asset = pathPattern.exec(url.pathname)?.[1];
    if (!asset) return deny(404);
    if (request.method !== "GET" && request.method !== "HEAD")
      return deny(405, { Allow: "GET, HEAD" });
    if (!(await authorized(url, asset, env.DK_RECORDING_SIGNING_KEY)))
      return deny(401);
    const key = objectPrefix + asset + ".mp3";
    if (request.method === "HEAD") {
      const head = await env.RECORDINGS.head(key);
      return isRecording(head)
        ? new Response(null, { headers: headersFor(head, head.size) })
        : deny(404);
    }
    const rangeHeader = request.headers.get("range");
    if (!rangeHeader) {
      const object = await env.RECORDINGS.get(key);
      return isRecording(object)
        ? new Response(object.body, {
            headers: headersFor(object, object.size),
          })
        : deny(404);
    }
    const head = await env.RECORDINGS.head(key);
    if (!isRecording(head)) return deny(404);
    const range = rangeOf(rangeHeader, head.size);
    if (!range) return deny(416, { "Content-Range": "bytes */" + head.size });
    const object = await env.RECORDINGS.get(key, {
      range,
      onlyIf: { etagMatches: head.etag },
    });
    if (!object?.body) return deny(404);
    const headers = headersFor(head, range.length);
    headers.set(
      "Content-Range",
      "bytes " +
        range.offset +
        "-" +
        (range.offset + range.length - 1) +
        "/" +
        head.size,
    );
    return new Response(object.body, { status: 206, headers });
  },
};

export default worker;
