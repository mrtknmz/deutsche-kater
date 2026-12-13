import { ArrowRight, Search } from "lucide-react";
import { notFound } from "next/navigation";
import Link from "@/components/study-link";
import { Empty, PageHeading } from "@/components/ui";
import { getR19Catalog, searchR19 } from "@/lib/r19/source";
import { foldedSearch } from "@/lib/r19/text";

const base = "/practice";
const pageSize = 24;

function chapterLink(chapter: string) {
  return base + "?" + new URLSearchParams({ chapter });
}

function topicLink(topic: string) {
  return base + "?" + new URLSearchParams({ topic });
}

function goalLink(goal: string, topic: string) {
  return base + "?" + new URLSearchParams({ goal, topic });
}

function resultLink(q: string, page: number) {
  return base + "?" + new URLSearchParams({ q, page: String(page) });
}

export async function PracticeDirectory({
  chapterId,
  topicCode,
  query = "",
  page,
}: {
  chapterId?: string;
  topicCode?: string;
  query?: string;
  page?: string;
}) {
  const catalog = await getR19Catalog();
  const topics = catalog.topics.filter((topic) => topic.objectives.length > 0);
  const chapters = new Map(
    catalog.chapters.map((chapter) => [chapter.id, chapter]),
  );
  const needle = query.trim().slice(0, 120);
  const topic =
    !needle && topicCode
      ? topics.find((item) => item.code === topicCode)
      : undefined;
  const chapter = !needle
    ? chapters.get(topic?.chapter_id ?? chapterId ?? "")
    : undefined;
  if (!needle && ((topicCode && !topic) || (chapterId && !chapter))) notFound();

  const chapterTopics = chapter
    ? topics.filter((item) => item.chapter_id === chapter.id)
    : [];
  const terms = foldedSearch(needle).split(/\s+/u).filter(Boolean);
  const matches = (text: string) => {
    const folded = foldedSearch(text);
    return terms.every((term) => folded.includes(term));
  };
  const results = new Map<
    string,
    {
      code: string;
      title: string;
      topicCode: string;
      topicTitle: string;
      rank: number;
    }
  >();
  let sourceUnavailable = false;
  if (needle.length >= 2) {
    let bodyHits = new Set<string>();
    try {
      bodyHits = new Set(
        (await searchR19(needle)).map((hit) => hit.topic_code),
      );
    } catch {
      sourceUnavailable = true;
    }
    for (const item of topics) {
      const section = chapters.get(item.chapter_id);
      const rank = matches(item.title + " " + item.de_title + " " + item.code)
        ? 1
        : bodyHits.has(item.code)
          ? 2
          : section && matches(section.title + " " + section.de_title)
            ? 3
            : Infinity;
      for (const goal of item.objectives) {
        const relevance = matches(goal.title + " " + goal.code) ? 0 : rank;
        if (relevance < (results.get(goal.code)?.rank ?? Infinity)) {
          results.set(goal.code, {
            code: goal.code,
            title: goal.title,
            topicCode: item.code,
            topicTitle: item.title,
            rank: relevance,
          });
        }
      }
    }
  }
  const ordered = [...results.values()].sort(
    (a, b) => a.rank - b.rank || a.code.localeCompare(b.code),
  );
  const pageCount = Math.max(1, Math.ceil(ordered.length / pageSize));
  const requestedPage = page && /^\d{1,3}$/.test(page) ? Number(page) : 1;
  const currentPage = Math.min(pageCount, Math.max(1, requestedPage));
  const visible = ordered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  return (
    <div className="practice-directory">
      {chapter && (
        <nav className="breadcrumbs" aria-label="Alıştırma yolu">
          <Link href={base}>Alıştırmalar</Link>
          {topic && (
            <>
              <span aria-hidden="true">›</span>
              <Link href={chapterLink(chapter.id)}>
                Bölüm {String(chapter.order).padStart(2, "0")}
              </Link>
            </>
          )}
        </nav>
      )}
      <PageHeading
        title={topic?.title ?? chapter?.title ?? "Alıştırmalar"}
        visuallyHidden={!chapter}
      >
        {(topic || chapter) && (
          <span lang="de">{topic?.de_title ?? chapter?.de_title}</span>
        )}
      </PageHeading>
      <form
        action={base}
        method="get"
        role="search"
        aria-label="Alıştırma araması"
        className="practice-search"
      >
        <label className="sr-only" htmlFor="practice-query">
          Alıştırmalarda ara
        </label>
        <input
          id="practice-query"
          name="q"
          type="search"
          minLength={2}
          maxLength={120}
          defaultValue={needle}
          placeholder="Alıştırmalarda ara"
        />
        <button className="button quiet" type="submit">
          <Search size={16} aria-hidden />
          Ara
        </button>
      </form>
      {needle ? (
        <section className="study-section" aria-labelledby="practice-results">
          <div className="practice-section-heading">
            <h2 id="practice-results">Arama sonuçları</h2>
            <Link className="text-link" href={base}>
              Tüm bölümler
            </Link>
          </div>
          {needle.length < 2 ? (
            <Empty>Aramak için en az iki karakter yaz.</Empty>
          ) : (
            <>
              {sourceUnavailable && (
                <p className="muted">
                  Ders metninde arama şu anda kullanılamıyor.
                </p>
              )}
              {visible.length ? (
                <>
                  <p className="study-row-meta">{ordered.length} sonuç</p>
                  <ol className="study-list">
                    {visible.map((entry) => (
                      <li key={entry.code}>
                        <Link href={goalLink(entry.code, entry.topicCode)}>
                          <span>
                            {entry.title}
                            <small>{entry.topicTitle}</small>
                          </span>
                          <ArrowRight size={16} aria-hidden />
                        </Link>
                      </li>
                    ))}
                  </ol>
                  {pageCount > 1 && (
                    <nav
                      className="practice-pagination"
                      aria-label="Arama sayfaları"
                    >
                      {currentPage > 1 && (
                        <Link
                          className="text-link"
                          href={resultLink(needle, currentPage - 1)}
                        >
                          Önceki sayfa
                        </Link>
                      )}
                      <span>
                        {currentPage} / {pageCount}
                      </span>
                      {currentPage < pageCount && (
                        <Link
                          className="text-link"
                          href={resultLink(needle, currentPage + 1)}
                        >
                          Sonraki sayfa
                        </Link>
                      )}
                    </nav>
                  )}
                </>
              ) : (
                <Empty>Sonuç bulunamadı.</Empty>
              )}
            </>
          )}
        </section>
      ) : topic ? (
        <section className="study-section">
          <div className="practice-section-heading">
            <h2>Alıştırmalar</h2>
            <Link className="text-link" href={`/learn/${topic.code}`}>
              Dersi aç
            </Link>
          </div>
          <ul className="study-list">
            {topic.objectives.map((goal) => (
              <li key={goal.code}>
                <Link href={goalLink(goal.code, topic.code)}>
                  <span>{goal.title}</span>
                  <ArrowRight size={16} aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : chapter ? (
        <section className="study-section">
          <h2>Konular</h2>
          {chapterTopics.length ? (
            <ul className="study-list">
              {chapterTopics.map((item) => (
                <li key={item.code}>
                  <Link href={topicLink(item.code)}>
                    <span>
                      {item.title}
                      <small lang="de">{item.de_title}</small>
                    </span>
                    <ArrowRight size={16} aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Bu bölümde henüz alıştırma yok.</Empty>
          )}
        </section>
      ) : (
        <section className="study-section">
          <h2>Bölümler</h2>
          <ol className="study-list practice-chapter-list">
            {catalog.chapters.map((item) => (
              <li key={item.id}>
                <Link href={chapterLink(item.id)}>
                  <span className="practice-chapter-label">
                    <span
                      className="practice-chapter-number"
                      aria-hidden="true"
                    >
                      {String(item.order).padStart(2, "0")}
                    </span>
                    <span>{item.title}</span>
                  </span>
                  <small className="study-row-meta">
                    {
                      topics.filter((entry) => entry.chapter_id === item.id)
                        .length
                    }{" "}
                    konu
                  </small>
                  <ArrowRight size={16} aria-hidden />
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
