"use client";
import { useState } from "react";
import Link from "next/link";
import type { Objective } from "@/lib/db/types";
import { Status, Progress } from "./ui";
export function Curriculum({ objectives }: { objectives: Objective[] }) {
  const [query, setQuery] = useState("");
  const [phase, setPhase] = useState("");
  const [state, setState] = useState("");
  const phases = [...new Set(objectives.map((o) => o.phase_code))];
  const filtered = objectives.filter(
    (o) =>
      (!phase || o.phase_code === phase) &&
      (!state || o.unlock_state === state) &&
      `${o.topic_code} ${o.title} ${o.module_name}`
        .toLocaleLowerCase("tr")
        .includes(query.toLocaleLowerCase("tr")),
  );
  return (
    <>
      <div className="filters">
        <input
          type="search"
          aria-label="Müfredatta ara"
          placeholder="Konu, kod veya modül ara…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label="Faz"
          value={phase}
          onChange={(e) => setPhase(e.target.value)}
        >
          <option value="">Tüm fazlar</option>
          {phases.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <select
          aria-label="Öğrenme durumu"
          value={state}
          onChange={(e) => setState(e.target.value)}
        >
          <option value="">Tüm durumlar</option>
          <option value="OPEN">Açık</option>
          <option value="OPEN_WITH_REVIEW">Kısa tekrar</option>
          <option value="MASTERED">Ustalaşıldı</option>
          <option value="LOCKED">Ön koşullu</option>
        </select>
      </div>
      <p className="muted" role="status">
        {filtered.length} hedef · Her hedef en az bir kez görünür; güçlü olduğun
        konularda Core Review ile ilerle.
      </p>
      <div className="card">
        {phases.map((p) => {
          const items = filtered.filter((o) => o.phase_code === p);
          if (!items.length) return null;
          return (
            <details
              className="phase"
              key={`${p}-${Boolean(query || phase || state)}`}
              open={query || phase || state ? true : undefined}
            >
              <summary>
                <span style={{ flex: 1 }}>
                  {p} <span className="muted">· {items[0]?.phase_name}</span>
                </span>
                <small>
                  {items.filter((o) => o.first_seen_at).length}/{items.length}{" "}
                  görüldü
                </small>
              </summary>
              <div className="module">
                <Progress
                  value={items.filter((o) => o.first_seen_at).length}
                  max={items.length}
                  label={`${p} görünür hedefler`}
                />
                {[...new Set(items.map((o) => o.module_code))].map((m) => (
                  <div key={m}>
                    <h3 style={{ marginTop: 25 }}>
                      {items.find((o) => o.module_code === m)?.module_name}
                    </h3>
                    {items
                      .filter((o) => o.module_code === m)
                      .map((o) => (
                        <Link
                          className="objective-row"
                          href={`/learn/${o.topic_code}`}
                          key={o.id}
                        >
                          <span className="number">{o.topic_code}</span>
                          <span className="title">{o.title}</span>
                          <Status value={o.unlock_state} />
                        </Link>
                      ))}
                  </div>
                ))}
              </div>
            </details>
          );
        })}
        {!filtered.length && (
          <p className="empty">Aramayı veya filtreleri değiştir.</p>
        )}
      </div>
    </>
  );
}
