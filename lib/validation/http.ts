import { z } from "zod";
import { NextResponse } from "next/server";
import { publicRequestOrigin } from "./public-origin";
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export function verifyOrigin(request: Request) {
  const origin = request.headers.get("origin");
  let valid = false;
  try {
    const expected = new URL(publicRequestOrigin(request));
    const supplied = origin ? new URL(origin) : null;
    valid = Boolean(
      supplied &&
      supplied.host === expected.host &&
      supplied.protocol === expected.protocol,
    );
  } catch {
    /* malformed / opaque origins are rejected */
  }
  if (!valid)
    throw new ApiError(403, "ORIGIN_DENIED", "İstek kaynağı doğrulanamadı.");
}
export async function parseBody<T>(
  request: Request,
  schema: z.ZodType<T>,
): Promise<T> {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    throw new ApiError(415, "JSON_REQUIRED", "JSON istek gerekli.");
  if (Number(request.headers.get("content-length") ?? 0) > 64000)
    throw new ApiError(413, "TOO_LARGE", "Yanıt çok uzun.");
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "EMPTY_BODY", "İstek boş.");
  let bytes = 0;
  let text = "";
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > 64000) {
      await reader.cancel();
      throw new ApiError(413, "TOO_LARGE", "Yanıt çok uzun.");
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    return schema.parse(JSON.parse(text + decoder.decode()));
  } catch {
    throw new ApiError(
      400,
      "INVALID_INPUT",
      "Alanları kontrol edip tekrar deneyin.",
    );
  }
}
export function apiJson(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
  });
}
export function apiFailure(error: unknown) {
  if (error instanceof ApiError)
    return apiJson({ error: error.message, code: error.code }, error.status);
  if (error instanceof z.ZodError)
    return apiJson(
      { error: "Veri doğrulanamadı. Tekrar deneyin.", code: "INVALID_DATA" },
      400,
    );
  // Deliberately do not serialize/log provider errors, request bodies, or connection values.
  return apiJson(
    {
      error: "İşlem tamamlanamadı. Yanıtınızı koruyup tekrar deneyin.",
      code: "REQUEST_FAILED",
    },
    500,
  );
}
export function dbResult<T>(
  result: { data: unknown; error: { code?: string } | null },
  schema: z.ZodType<T>,
): T {
  if (result.error) {
    if (result.error.code === "42501")
      throw new ApiError(
        403,
        "ACCESS_DENIED",
        "Bu işlem için erişim koşulları sağlanmıyor.",
      );
    if (result.error.code === "40001")
      throw new ApiError(
        409,
        "STATE_CHANGED",
        "İlerleme başka bir işlemle güncellendi. Tekrar deneyin.",
      );
    throw new ApiError(
      503,
      "DATABASE_UNAVAILABLE",
      "Veriler şu anda yüklenemiyor. Tekrar deneyin.",
    );
  }
  return schema.parse(result.data);
}
