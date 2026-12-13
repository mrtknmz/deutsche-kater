import release from "@/content/r19/release.json";
import { personalRecord } from "@/lib/r19/personal-learning-types";
export class WorkspaceError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function loadWorkspace(key: string, signal?: AbortSignal) {
  const r = await fetch("/api/r19/workspace?key=" + encodeURIComponent(key), {
    signal,
    cache: "no-store",
  });
  const data = await r.json();
  if (!r.ok)
    throw new WorkspaceError(data.error ?? "Kayıt açılamadı.", r.status);
  return personalRecord.parse(data);
}
export async function storeWorkspace(
  key: string,
  value: unknown | null,
  expectedRevision: number,
  signal?: AbortSignal,
) {
  const r = await fetch("/api/r19/workspace", {
    method: "POST",
    signal,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      editionId: release.edition_id,
      key,
      value,
      expectedRevision,
    }),
  });
  const data = await r.json();
  if (!r.ok)
    throw new WorkspaceError(
      data.error ?? "Kayıt eşitlenemedi. Bu cihazdaki metin korunuyor.",
      r.status,
    );
  return personalRecord.parse(data);
}
