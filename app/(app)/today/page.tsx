import Link from "@/components/study-link";
import { ArrowRight } from "lucide-react";
import { DateText, PageHeading, Empty } from "@/components/ui";
import { getDue, getPreferences, getToday } from "@/lib/db/queries";
import { getR19Catalog } from "@/lib/r19/source";

const allReviews = "/today?reviews=all";
const pageSize = 20;

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ reviews?: string; chapter?: string; page?: string }>;
}) {
  const params = await searchParams;
  const showAll = params.reviews === "all";
  const [catalog, due, plan, preferences] = await Promise.all([
    getR19Catalog(),
    getDue(),
    showAll ? null : getToday(),
    showAll ? null : getPreferences(),
  ]);
  const entries = catalog.topics.flatMap((topic) =>
    topic.objectives.map((goal) => ({ topic, goal })),
  );
  const byId = new Map(entries.map((entry) => [entry.goal.id, entry]));
  const byCode = Map.groupBy(entries, (entry) => entry.goal.code);
  const chapter = catalog.chapters.find((entry) => entry.id === params.chapter);
  const reviews = due.flatMap((entry) => {
    const topic = byCode
      .get(entry.topic_code)
      ?.find(
        (entry) =>
          !showAll || !chapter || entry.topic.chapter_id === chapter.id,
      )?.topic;
    return topic ? [{ ...entry, topic }] : [];
  });
  const count = Math.max(1, Math.ceil(reviews.length / pageSize));
  const wanted =
    typeof params.page === "string" && /^\d{1,3}$/.test(params.page)
      ? Number(params.page)
      : 1;
  const page = Math.max(1, Math.min(wanted, count));
  const pageHref = (next: number) => {
    const q = new URLSearchParams({ reviews: "all" });
    if (chapter) q.set("chapter", chapter.id);
    if (next > 1) q.set("page", String(next));
    return "/today?" + q;
  };
  const dueItems = (list: typeof reviews, showDate: boolean) => (
    <ul className="study-list">
      {list.map((goal) => (
        <li key={goal.topic_code}>
          <Link
            href={`/practice?goal=${goal.topic_code}&topic=${goal.topic.code}`}
          >
            <span>
              {goal.title}
              {showDate && <small>{goal.topic.title}</small>}
            </span>
            {showDate && (
              <span className="study-row-meta">
                <DateText value={goal.next_review_at} />
              </span>
            )}
            <ArrowRight size={15} aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );

  if (showAll) {
    return (
      <div className="practice-directory">
        <nav className="breadcrumbs" aria-label="Tekrar yolu">
          <Link href="/today">Bugün</Link>
        </nav>
        <PageHeading title="Tüm tekrarlar" />
        <form
          className="review-filters"
          action="/today"
          method="get"
          aria-label="Tekrarları süz"
        >
          <input type="hidden" name="reviews" value="all" />
          <label className="field">
            <span>Bölüm</span>
            <select name="chapter" defaultValue={chapter?.id ?? ""}>
              <option value="">Tüm bölümler</option>
              {catalog.chapters.map((item) => (
                <option value={item.id} key={item.id}>
                  {String(item.order).padStart(2, "0")} · {item.title}
                </option>
              ))}
            </select>
          </label>
          <button className="button secondary" type="submit">
            Göster
          </button>
        </form>
        {reviews.length ? (
          dueItems(reviews.slice((page - 1) * pageSize, page * pageSize), true)
        ) : (
          <Empty>
            {chapter
              ? "Bu bölümde tekrar zamanı gelmiş alıştırma yok."
              : "Şu anda tekrar zamanı gelmiş alıştırma yok."}
          </Empty>
        )}
        {count > 1 && (
          <nav className="practice-pagination" aria-label="Tekrar sayfaları">
            {page > 1 && (
              <Link className="text-link" href={pageHref(page - 1)}>
                Önceki sayfa
              </Link>
            )}
            <span>
              {page} / {count}
            </span>
            {page < count && (
              <Link className="text-link" href={pageHref(page + 1)}>
                Sonraki sayfa
              </Link>
            )}
          </nav>
        )}
      </div>
    );
  }

  const unread = catalog.topics.find((topic) => !topic.read_at);
  const workTime = preferences?.preferred_study_time?.slice(0, 5);
  const labels: Record<string, string> = {
    review: "Tekrar",
    error_bank: "Önceki yanıt",
    learn: "Okuma",
    grammar_production: "Alıştırma",
  };
  const states: Record<string, string> = {
    completed: "Tamamlandı",
    active: "Sürüyor",
    skipped: "Atlandı",
  };
  return (
    <>
      <PageHeading title="Bugün" visuallyHidden />
      <div className="session-entry">
        <Link className="button" href="/study">
          Çalışmaya başla <ArrowRight size={16} aria-hidden />
        </Link>
        <Link className="text-link" href="/words?due=1">
          Kelime tekrarları
        </Link>
      </div>
      <div className="study-flow">
        <div className="study-toolbar">
          <div className="study-toolbar-meta">
            <span>
              Günlük hedef: <strong>{plan?.target_minutes} dk</strong>
            </span>
            <span>
              Çalışma saati:{" "}
              {workTime ? (
                <time dateTime={workTime}>{workTime}</time>
              ) : (
                "Belirlenmedi"
              )}
            </span>
          </div>
          <Link className="text-link" href="/settings">
            Çalışma ayarları
          </Link>
        </div>
        <section className="study-section">
          <div className="practice-section-heading">
            <h2>Tekrarlar{reviews.length > 0 ? ` · ${reviews.length}` : ""}</h2>
            <Link className="text-link" href={allReviews}>
              Tüm tekrarlar <ArrowRight size={15} aria-hidden />
            </Link>
          </div>
          {reviews.length ? (
            dueItems(reviews.slice(0, 10), false)
          ) : (
            <Empty>Şu anda bekleyen tekrar yok.</Empty>
          )}
        </section>
        {unread && (
          <section className="study-section">
            <h2>Sıradaki konu</h2>
            <ul className="study-list">
              <li>
                <Link href={`/learn/${unread.code}`}>
                  <span>{unread.title}</span>
                  <ArrowRight size={15} aria-hidden />
                </Link>
              </li>
            </ul>
          </section>
        )}
        <section className="study-section">
          <h2>Çalışma önerileri</h2>
          {plan?.daily_study_plan_items.length ? (
            <ol className="study-list">
              {[...plan.daily_study_plan_items]
                .sort((a, b) => a.item_order - b.item_order)
                .map((item) => {
                  const entry = item.objective_id
                    ? byId.get(item.objective_id)
                    : undefined;
                  if (!entry) return null;
                  const { topic, goal } = entry;
                  const href =
                    item.activity_type === "learn"
                      ? `/learn/${topic.code}`
                      : `/practice?goal=${goal.code}&topic=${topic.code}`;
                  return (
                    <li key={item.id}>
                      <Link href={href}>
                        <span>
                          {goal.title}
                          <small>
                            {labels[item.activity_type] ?? "Çalışma"} ·{" "}
                            {item.planned_minutes} dk
                          </small>
                        </span>
                        {states[item.status] && (
                          <span className="study-row-meta">
                            {states[item.status]}
                          </span>
                        )}
                        <ArrowRight size={15} aria-hidden />
                      </Link>
                    </li>
                  );
                })}
            </ol>
          ) : (
            <Empty>Bugün için çalışma önerisi yok.</Empty>
          )}
        </section>
      </div>
    </>
  );
}
