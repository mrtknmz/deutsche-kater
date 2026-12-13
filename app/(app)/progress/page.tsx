import { ArrowRight, Search } from "lucide-react";
import { notFound } from "next/navigation";
import Link from "@/components/study-link";
import { PageHeading, Progress, DateText, Empty } from "@/components/ui";
import { getR19TopicPracticeState } from "@/lib/r19/dashboard";
import { getR19Catalog, getR19Progress } from "@/lib/r19/source";
import { readingLabels } from "@/lib/r19/reading-labels";
import { foldedSearch } from "@/lib/r19/text";
import { ApiError } from "@/lib/validation/http";

const base = "/progress";
const pageSize = 24;
const href = (params: Record<string, string>) =>
  base + "?" + new URLSearchParams(params);
const practiceHref = (goal: string, topic: string) =>
  "/practice?" + new URLSearchParams({ goal, topic });
const number = (order: number) => String(order).padStart(2, "0");

function unavailable(error: unknown) {
  if (error instanceof ApiError && error.code === "DATABASE_UNAVAILABLE")
    return null;
  throw error;
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [catalog, params] = await Promise.all([getR19Catalog(), searchParams]);
  const field = (name: string) =>
    typeof params[name] === "string" ? params[name] : "";
  const query = field("q").trim().slice(0, 120);
  const chapterId = field("chapter");
  const topicCode = field("topic");
  const topic =
    !query && topicCode
      ? catalog.topics.find((item) => item.code === topicCode)
      : undefined;
  const chapter = !query
    ? catalog.chapters.find(
        (item) => item.id === (topic?.chapter_id ?? chapterId),
      )
    : undefined;
  if (!query && ((topicCode && !topic) || (chapterId && !chapter))) notFound();

  const topicsByChapter = Map.groupBy(
    catalog.topics,
    (item) => item.chapter_id,
  );
  const summary = !query && !chapter;
  const [progress, states] = await Promise.all([
    summary ? getR19Progress().catch(unavailable) : null,
    topic ? getR19TopicPracticeState(topic.code).catch(unavailable) : null,
  ]);
  const goalStates = new Map(states?.map((item) => [item.objective_id, item]));
  const terms = foldedSearch(query).split(/\s+/u).filter(Boolean);
  const matches = (...values: string[]) => {
    const value = foldedSearch(values.join(" "));
    return terms.length > 0 && terms.every((term) => value.includes(term));
  };
  const results = new Map<
    string,
    { url: string; title: string; detail: string; rank: number }
  >();
  if (query.length >= 2) {
    for (const item of catalog.chapters) {
      if (matches(item.title, item.de_title, "Bölüm " + number(item.order))) {
        results.set(item.id, {
          url: href({ chapter: item.id }),
          title: item.title,
          detail: "Bölüm " + number(item.order),
          rank: 0,
        });
      }
    }
    for (const item of catalog.topics) {
      if (matches(item.title, item.de_title, item.code)) {
        results.set(item.code, {
          url: href({ topic: item.code }),
          title: item.title,
          detail: "Konu",
          rank: 1,
        });
      }
      for (const goal of item.objectives) {
        if (!results.has(goal.code) && matches(goal.title, goal.code)) {
          results.set(goal.code, {
            url: href({ topic: item.code }) + "#" + goal.code,
            title: goal.title,
            detail: item.title,
            rank: 2,
          });
        }
      }
    }
  }
  const ordered = [...results.values()].sort((a, b) => a.rank - b.rank);
  const pageCount = Math.max(1, Math.ceil(ordered.length / pageSize));
  const pageValue = field("page");
  const page = Math.max(
    1,
    Math.min(pageCount, /^\d{1,3}$/.test(pageValue) ? Number(pageValue) : 1),
  );

  return (
    <div className="practice-directory progress-directory">
      {chapter && (
        <nav className="breadcrumbs" aria-label="İlerleme yolu">
          <Link href={base}>İlerleme</Link>
          {topic && (
            <>
              <span aria-hidden>›</span>
              <Link href={href({ chapter: chapter.id })}>
                Bölüm {number(chapter.order)}
              </Link>
            </>
          )}
        </nav>
      )}
      <PageHeading
        title={topic?.title ?? chapter?.title ?? "İlerleme"}
        visuallyHidden={!chapter}
      >
        {chapter && (
          <span lang="de">{topic?.de_title ?? chapter.de_title}</span>
        )}
      </PageHeading>
      {progress && (
        <div className="study-metrics progress-summary">
          <section className="study-section">
            <h2>Okunan konular</h2>
            <p className="study-metric-value">
              {progress.topics_read} / {progress.topics_total}
            </p>
            <Progress
              value={progress.topics_read}
              max={progress.topics_total}
              label="Okunan konular"
            />
          </section>
          <section className="study-section">
            <h2>Alıştırmayla ölçülen hedefler</h2>
            <p className="study-metric-value">
              {progress.practice_objectives_measured}
            </p>
            {progress.due_reviews > 0 && (
              <Link className="text-link" href="/today">
                {progress.due_reviews} hedef tekrar bekliyor
              </Link>
            )}
          </section>
        </div>
      )}
      {summary && !progress && (
        <p role="status" className="muted">
          İlerleme özeti şu anda yüklenemedi.
        </p>
      )}
      <form
        action={base}
        method="get"
        role="search"
        aria-label="İlerleme araması"
        className="practice-search"
      >
        <label className="sr-only" htmlFor="progress-query">
          İlerlemede ara
        </label>
        <input
          id="progress-query"
          name="q"
          type="search"
          minLength={2}
          maxLength={120}
          defaultValue={query}
          placeholder="İlerlemede ara"
        />
        <button className="button quiet" type="submit">
          <Search size={16} aria-hidden />
          Ara
        </button>
      </form>
      {query ? (
        <section className="study-section">
          <div className="practice-section-heading">
            <h2>Arama sonuçları</h2>
            <Link className="text-link" href={base}>
              Tüm bölümler
            </Link>
          </div>
          {ordered.length ? (
            <>
              <p className="study-row-meta">{ordered.length} sonuç</p>
              <ol className="study-list">
                {ordered
                  .slice((page - 1) * pageSize, page * pageSize)
                  .map((item) => (
                    <li key={item.url}>
                      <Link href={item.url}>
                        <span>
                          {item.title}
                          <small>{item.detail}</small>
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
                  {page > 1 && (
                    <Link
                      className="text-link"
                      href={href({ q: query, page: String(page - 1) })}
                    >
                      Önceki sayfa
                    </Link>
                  )}
                  <span>
                    {page} / {pageCount}
                  </span>
                  {page < pageCount && (
                    <Link
                      className="text-link"
                      href={href({ q: query, page: String(page + 1) })}
                    >
                      Sonraki sayfa
                    </Link>
                  )}
                </nav>
              )}
            </>
          ) : (
            <Empty>
              {query.length < 2
                ? "Aramak için en az iki karakter yaz."
                : "Sonuç bulunamadı."}
            </Empty>
          )}
        </section>
      ) : topic ? (
        <>
          <section className="study-section progress-topic-status">
            <div className="practice-section-heading">
              <h2>Okuma kaydı</h2>
              <Link className="text-link" href={"/learn/" + topic.code}>
                Dersi aç
              </Link>
            </div>
            <dl>
              <div>
                <dt>Okuma durumu</dt>
                <dd>
                  {topic.read_at ? (
                    <>
                      Okundu · <DateText value={topic.read_at} />
                    </>
                  ) : (
                    "Henüz okunmadı"
                  )}
                </dd>
              </div>
              <div>
                <dt>Konu bilgim</dt>
                <dd>
                  {topic.self_assessment
                    ? readingLabels[topic.self_assessment]
                    : "Henüz değerlendirilmedi"}
                </dd>
              </div>
            </dl>
          </section>
          <section className="study-section">
            <h2>Alıştırma kaydı</h2>
            {!states && (
              <p role="status" className="muted">
                Alıştırma kaydı şu anda yüklenemedi.
              </p>
            )}
            {topic.objectives.length ? (
              <ul className="study-list">
                {topic.objectives.map((goal) => {
                  const record = goalStates.get(goal.id);
                  return (
                    <li id={goal.code} key={goal.code}>
                      <Link href={practiceHref(goal.code, topic.code)}>
                        <span>{goal.title}</span>
                        {states && (
                          <span className="study-row-meta">
                            {record?.due
                              ? "Tekrar zamanı"
                              : record?.attempts_count
                                ? "Ölçüldü"
                                : "Ölçüm yok"}
                          </span>
                        )}
                        <ArrowRight size={16} aria-hidden />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty>Bu konu için alıştırma yok.</Empty>
            )}
          </section>
        </>
      ) : chapter ? (
        <section className="study-section">
          <h2>Konular</h2>
          <ol className="study-list">
            {(topicsByChapter.get(chapter.id) ?? []).map((item) => (
              <li key={item.code}>
                <Link href={href({ topic: item.code })}>
                  <span>
                    {item.title}
                    <small lang="de">{item.de_title}</small>
                  </span>
                  <span className="study-row-meta">
                    {item.read_at ? "Okundu" : "Okunmadı"}
                  </span>
                  <ArrowRight size={16} aria-hidden />
                </Link>
              </li>
            ))}
          </ol>
        </section>
      ) : (
        <section className="study-section">
          <h2>Bölümler</h2>
          <ol className="study-list practice-chapter-list">
            {catalog.chapters.map((item) => {
              const topics = topicsByChapter.get(item.id) ?? [];
              return (
                <li key={item.id}>
                  <Link href={href({ chapter: item.id })}>
                    <span className="practice-chapter-label">
                      <span className="practice-chapter-number" aria-hidden>
                        {number(item.order)}
                      </span>
                      <span>{item.title}</span>
                    </span>
                    <span className="study-row-meta progress-count">
                      {topics.filter((entry) => entry.read_at).length} /{" "}
                      {topics.length}
                    </span>
                    <ArrowRight size={16} aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
}
