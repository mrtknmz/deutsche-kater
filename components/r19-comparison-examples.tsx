"use client";
import { useRef, useState } from "react";
import { post } from "@/lib/client-http";
import type { ComparisonCache } from "@/lib/r19/comparison-types";
export function R19ComparisonExamples({
  initial,
  pairId,
  editionId,
  labels,
}: {
  initial: ComparisonCache;
  pairId: string;
  editionId: string;
  labels: [string, string];
}) {
  const [data, setData] = useState(initial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const pending = useRef<string | null>(null);
  return (
    <section className="comparison-extra" aria-label="Yeni durumlar">
      <div className="comparison-extra-heading">
        <h2>Yeni durumlar</h2>
        <button
          className="button secondary"
          disabled={busy}
          onClick={async () => {
            if (busy) return;
            setBusy(true);
            setError("");
            setNotice("");
            pending.current ??= crypto.randomUUID();
            try {
              const saved = await post<ComparisonCache>("/api/r19/compare", {
                editionId,
                pairId,
                requestId: pending.current,
                expectedRevision: data.revision,
              });
              setData(saved);
              pending.current = null;
            } catch (e) {
              if ((e as { status?: number }).status === 409) {
                try {
                  const r = await fetch("/api/r19/compare?pair=" + pairId, {
                    cache: "no-store",
                  });
                  if (!r.ok) throw Error();
                  setData(await r.json());
                  pending.current = null;
                  setNotice(
                    "Örnekler başka bir yerde yenilendi. Güncel örnekleri görüyorsun.",
                  );
                  return;
                } catch {}
              }
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy
            ? "Örnekler hazırlanıyor…"
            : data.value
              ? "Başka örnekler"
              : "İki yeni durum"}
        </button>
      </div>
      {busy && <p role="status">Örnekler hazırlanıyor…</p>}
      {error && (
        <p className="alert danger" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="alert feedback" role="status">
          {notice}
        </p>
      )}
      {data.value?.situations.map((s, index) => (
        <article
          className="comparison-situation"
          key={data.value!.requestId + index}
        >
          <h3>{s.contextTr}</h3>
          <div className="comparison-columns">
            {[
              [s.leftDe, s.leftTr],
              [s.rightDe, s.rightTr],
            ].map(([de, tr], side) => (
              <div key={side}>
                <h4 lang="de">{labels[side]}</h4>
                <p className="comparison-german" lang="de">
                  {de}
                </p>
                <p>{tr}</p>
              </div>
            ))}
          </div>
        </article>
      ))}
    </section>
  );
}
