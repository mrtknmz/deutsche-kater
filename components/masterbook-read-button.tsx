"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function MasterbookReadButton({
  chapterId,
  alreadyRead,
}: {
  chapterId: string;
  alreadyRead: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function markRead() {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/masterbook/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chapterId, event: "read" }),
      });
      const result = (await response.json()) as { error?: unknown };
      if (!response.ok)
        throw new Error(
          typeof result.error === "string"
            ? result.error
            : "İlerleme kaydedilemedi. Yeniden deneyebilirsin.",
        );
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "İlerleme kaydedilemedi. Yeniden deneyebilirsin.",
      );
    } finally {
      setPending(false);
    }
  }

  if (alreadyRead)
    return <span className="badge active">Okudum</span>;

  return (
    <div>
      <button className="button" onClick={markRead} disabled={pending}>
        {pending ? "Kaydediliyor…" : "Okudum olarak işaretle"}
      </button>
      {error ? (
        <p className="field-error" role="alert" style={{ marginTop: 10 }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
