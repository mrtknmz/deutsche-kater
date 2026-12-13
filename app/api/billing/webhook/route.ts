import { applyEvent, parseEvent, validSignature } from "@/lib/billing/webhook";
import { apiJson } from "@/lib/validation/http";

export const runtime = "nodejs";
const maxBytes = 512 * 1024;
async function readRawBody(request: Request) {
  if (Number(request.headers.get("content-length")) > maxBytes) return null;
  const chunks: Uint8Array[] = [];
  let length = 0;
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks, length);
    length += value.length;
    if (length > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

export async function POST(request: Request) {
  const secret = process.env.PADDLE_WEBHOOK_SECRET;
  if (!secret) return apiJson({ ok: false }, 503);
  const signature = request.headers.get("paddle-signature");
  if (!signature) return apiJson({ ok: false }, 401);
  const raw = await readRawBody(request);
  if (!raw) return apiJson({ ok: false }, 413);
  if (!validSignature(raw, signature, secret))
    return apiJson({ ok: false }, 401);
  try {
    const event = parseEvent(JSON.parse(new TextDecoder().decode(raw)));
    if (event) await applyEvent(event);
    return apiJson({ ok: true });
  } catch {
    // Do not log payloads, portal URLs, credentials or provider errors.
    return apiJson({ ok: false }, 503);
  }
}
