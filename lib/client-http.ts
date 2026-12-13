export async function post<T>(
  url: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const payload = JSON.stringify(body);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error("Bağlantı kurulamadı. Biraz sonra tekrar deneyebilirsin.");
  }
  const fallback = () =>
    Object.assign(
      new Error("İşlem tamamlanamadı. Biraz sonra tekrar deneyebilirsin."),
      { status: response.status },
    );
  const data: unknown = await response.json().catch(() => {
    throw fallback();
  });
  if (!response.ok)
    throw Object.assign(new Error(errorMessage(data) ?? fallback().message), {
      status: response.status,
      code:
        data &&
        typeof data === "object" &&
        "code" in data &&
        typeof data.code === "string"
          ? data.code
          : undefined,
    });
  return data as T;
}

function errorMessage(data: unknown) {
  return data &&
    typeof data === "object" &&
    "error" in data &&
    typeof data.error === "string" &&
    data.error.trim()
    ? data.error
    : undefined;
}
