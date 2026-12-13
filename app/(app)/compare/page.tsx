import Link from "@/components/study-link";
import { notFound } from "next/navigation";
import { PageHeading } from "@/components/ui";
import { R19_EDITION_ID } from "@/lib/r19/source";
import { comparisonFor } from "@/lib/r19/comparison-content";
import {
  comparisonMaterial,
  comparisonRecommendations,
  getComparisonCache,
} from "@/lib/r19/comparison-learning";
import { R19ComparisonExamples } from "@/components/r19-comparison-examples";
import { queryValue, type PageQuery } from "@/lib/validation/page-query";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<PageQuery>;
}) {
  const p = await searchParams;
  const pairId = queryValue(p, "pair");
  const selectedTopic = queryValue(p, "topic");
  if (pairId) {
    if (!comparisonFor(pairId)) notFound();
    const verified = await comparisonMaterial(pairId);
    const { pair, passages, topics } = verified;
    const cache = await getComparisonCache(pairId, verified);
    return (
      <div className="comparison-page">
        <PageHeading title="Karşılaştırmalar" visuallyHidden />
        <nav className="breadcrumbs" aria-label="Karşılaştırma yolu">
          <Link href="/compare">Karşılaştırmalar</Link>
          <span aria-hidden>›</span>
          <span lang="de">{pair.title}</span>
        </nav>
        <header className="comparison-intro">
          <h2 lang="de">{pair.title}</h2>
          <p>{pair.intro}</p>
        </header>
        <div className="comparison-columns comparison-rules">
          {pair.sides.map((s) => (
            <section key={s.label}>
              <h3 lang="de">{s.label}</h3>
              <p>{s.explanation}</p>
              <p className="comparison-german" lang="de">
                {s.example}
              </p>
              <p>{s.translation}</p>
            </section>
          ))}
        </div>
        <p className="comparison-nuance">{pair.nuance}</p>
        <nav className="comparison-sources" aria-label="İlgili dersler">
          {topics.map((t) => (
            <Link
              className="text-link"
              key={t.code}
              href={`/learn/${t.code}#${passages.find((n) => n.topicCode === t.code)!.sourceId}`}
            >
              {t.title} →
            </Link>
          ))}
        </nav>
        <R19ComparisonExamples
          key={pair.id}
          initial={cache}
          pairId={pair.id}
          editionId={R19_EDITION_ID}
          labels={[pair.sides[0].label, pair.sides[1].label]}
        />
        <div className="study-entry-links">
          <Link
            className="button secondary"
            href={`/study?topic=${pair.topics[0]}`}
          >
            Bu konuyu çalış →
          </Link>
          <Link
            className="text-link"
            href={`/practice?topic=${pair.topics[0]}`}
          >
            Alıştırmaları aç →
          </Link>
        </div>
      </div>
    );
  }
  const items = await comparisonRecommendations(),
    filtered = selectedTopic
      ? items.filter((i) => i.pair.topics.includes(selectedTopic))
      : items;
  return (
    <div className="comparison-directory">
      <PageHeading title="Karşılaştırmalar" />
      <nav className="study-entry-links">
        <Link className="text-link" href="/errors">
          Yanıtlarım →
        </Link>
        {selectedTopic && (
          <Link className="text-link" href="/compare">
            Bütün karşılaştırmalar →
          </Link>
        )}
      </nav>
      {filtered.length ? (
        <ul className="comparison-list">
          {filtered.map(({ pair, related }) => (
            <li key={pair.id}>
              <Link href={`/compare?pair=${pair.id}`}>
                <span>
                  <strong lang="de">{pair.title}</strong>
                  <small>{pair.intro}</small>
                </span>
                {related && (
                  <span className="comparison-related">
                    Yanıtlarınla ilgili
                  </span>
                )}
                <span aria-hidden>→</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p>Bu konu için ayrı bir karşılaştırma henüz yok.</p>
      )}
    </div>
  );
}
