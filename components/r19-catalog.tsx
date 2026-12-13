"use client";
import Link from "@/components/study-link";
import { useEffect, useState } from "react";
import { ArrowRight, Check, Search } from "lucide-react";
import type { R19Catalog } from "@/lib/r19/types";
import { foldedSearch } from "@/lib/r19/text";

type Hit = {
  topic_code: string;
  topic_title: string;
  fragment: string;
  excerpt: string;
};
export function R19Catalog({ catalog }: { catalog: R19Catalog }) {
  const [query, setQuery] = useState("");
  const [remote, setRemote] = useState<{ query: string; hits: Hit[] } | null>(
    null,
  );
  const [error, setError] = useState("");
  const needle = query.trim();
  useEffect(() => {
    if (needle.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/r19/search?q=${encodeURIComponent(needle)}`,
          { signal: controller.signal },
        );
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.error ?? "Arama şu anda yüklenemedi.");
        if (!controller.signal.aborted) {
          setRemote({ query: needle, hits: result });
          setError("");
        }
      } catch (caught) {
        if (!controller.signal.aborted) setError((caught as Error).message);
      }
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [needle]);
  return (
    <div className="r19-catalog stack">
      <div className="r19-catalog-summary">
        <span>
          {catalog.chapters.length} bölüm · {catalog.topics.length} konu
        </span>
      </div>
      <label className="r19-search">
        <Search size={20} aria-hidden />
        <span className="sr-only">Derste ara</span>
        <input
          type="search"
          maxLength={200}
          placeholder="Derste ara"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setError("");
          }}
        />
      </label>
      {needle.length >= 2 ? (
        <section
          className="card r19-search-results"
          aria-label="Arama sonuçları"
          aria-busy={remote?.query !== needle && !error}
        >
          {error ? (
            <p role="alert">{error}</p>
          ) : remote?.query !== needle ? (
            <p role="status" className="muted">
              Derste aranıyor…
            </p>
          ) : remote.hits.length ? (
            <ol className="r19-topic-list">
              {remote.hits.map((hit) => (
                <li key={`${hit.topic_code}:${hit.fragment}`}>
                  <Link href={`/learn/${hit.topic_code}#${hit.fragment}`}>
                    <span>
                      <strong>{hit.topic_title}</strong>
                      <small>{hit.excerpt}</small>
                    </span>
                    <ArrowRight size={16} aria-hidden />
                  </Link>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">Sonuç bulunamadı.</p>
          )}
        </section>
      ) : (
        catalog.chapters.map((chapter) => {
          const topics = catalog.topics.filter(
            (t) =>
              t.chapter_id === chapter.id &&
              (!needle ||
                foldedSearch(`${t.title} ${t.de_title}`).includes(
                  foldedSearch(needle),
                )),
          );
          if (!topics.length) return null;
          return (
            <section className="r19-chapter" key={chapter.id}>
              <header>
                <span className="r19-chapter-number">
                  {String(chapter.order).padStart(2, "0")}
                </span>
                <div>
                  <h2>
                    <Link href={`/masterbook/${chapter.id}`}>
                      {chapter.title}
                    </Link>
                  </h2>
                  <p lang="de">{chapter.de_title}</p>
                </div>
              </header>
              <ol className="r19-topic-list">
                {topics.map((topic) => (
                  <li key={topic.id}>
                    <Link href={`/learn/${topic.code}`}>
                      <span>
                        <strong>{topic.title}</strong>
                        <small lang="de">{topic.de_title}</small>
                      </span>
                      {topic.read_at ? (
                        <Check size={17} aria-label="Okundu" />
                      ) : (
                        <ArrowRight size={16} aria-hidden />
                      )}
                    </Link>
                  </li>
                ))}
              </ol>
            </section>
          );
        })
      )}
    </div>
  );
}
