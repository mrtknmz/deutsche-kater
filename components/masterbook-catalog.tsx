"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowUpRight, BookOpen } from "lucide-react";
import type { MasterbookSection } from "@/lib/masterbook/catalog";
import { Progress } from "@/components/ui";

type SectionList = (MasterbookSection & {
  progress: { read_at: string | null } | null;
})[];

function pageLabel(start: number, end: number) {
  return start === end ? `Sayfa ${start}` : `Sayfa ${start}–${end}`;
}

export function MasterbookCatalog({ sections }: { sections: SectionList }) {
  const [query, setQuery] = useState("");
  const completed = sections.filter(
    (section) => section.progress?.read_at,
  ).length;
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("tr");
    return sections.filter(
      (section) =>
        !needle || section.title.toLocaleLowerCase("tr").includes(needle),
    );
  }, [query, sections]);

  return (
    <div className="stack">
      <section
        className="card masterbook-hero"
        aria-label="Deutsch Wiederholung Masterbook"
      >
        <Image
          src="/masterbook-cover.webp"
          alt="Deutsch Wiederholung Masterbook kitabının kapağı"
          width={612}
          height={792}
          priority
          className="masterbook-cover"
        />
        <div className="masterbook-hero-copy">
          <div className="eyebrow">112 SAYFA · 19 BÖLÜM</div>
          <h2>Deutsch Wiederholung Masterbook</h2>
          <p className="muted">
            Bir bölüm seç; PDF ilgili sayfada açılsın. Nerede kaldığını buradan
            takip edebilirsin.
          </p>
          <Progress
            value={completed}
            max={sections.length}
            label="Okunan bölüm sayısı"
          />
          <p className="muted" role="status" style={{ marginTop: 10 }}>
            {completed} / {sections.length} bölüm okundu
          </p>
          <a
            className="button secondary"
            href="/api/resources/master#page=1"
            target="_blank"
            rel="noreferrer"
          >
            <BookOpen size={17} aria-hidden="true" /> Kitabın tamamını aç
          </a>
        </div>
      </section>

      <div className="filters masterbook-filter">
        <input
          type="search"
          aria-label="Kitapta bölüm ara"
          placeholder="Bölüm adı ara…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      <section className="card" aria-label="Kitap bölümleri">
        <ol className="masterbook-list">
          {filtered.map((section) => (
            <li key={section.id} className="masterbook-entry">
              <Link
                href={`/masterbook/${section.id}`}
                className="masterbook-entry-main"
              >
                <span className="number">
                  {section.kind === "chapter"
                    ? String(section.sequence).padStart(2, "0")
                    : "·"}
                </span>
                <span className="masterbook-entry-title">
                  <strong>{section.title}</strong>
                  <small>{pageLabel(section.pageStart, section.pageEnd)}</small>
                </span>
                <span
                  className={`badge${section.progress?.read_at ? " active" : ""}`}
                >
                  {section.progress?.read_at ? "Okundu" : "Açık"}
                </span>
                <ArrowUpRight size={18} aria-hidden="true" />
              </Link>
            </li>
          ))}
          {!filtered.length ? (
            <li className="empty">Bu adla bir bölüm bulamadım.</li>
          ) : null}
        </ol>
      </section>
    </div>
  );
}
