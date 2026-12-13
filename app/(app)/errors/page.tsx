import { ArrowRight, Search } from "lucide-react";
import Link from "@/components/study-link";
import { DateText, Empty, PageHeading } from "@/components/ui";
import {
  answerFilters,
  answerHref,
  answerStatuses,
  attemptStatus,
  getAnswerPage,
} from "@/lib/r19/attempts";
import { getR19Catalog } from "@/lib/r19/source";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ topic?: string; status?: string; page?: string }>;
}) {
  const [params, catalog] = await Promise.all([searchParams, getR19Catalog()]);
  const filters = answerFilters(params);
  const { page, status } = filters;
  const selected = catalog.topics.find((topic) => topic.code === filters.topic);
  const location = { ...filters, topic: selected?.code };
  const { rows, hasMore } = await getAnswerPage(
    status,
    page,
    selected?.objectives.map((goal) => goal.id),
  );
  const goals = new Map(
    catalog.topics.flatMap((t) =>
      t.objectives.map((o) => [o.id, o.title] as const),
    ),
  );
  const topicsByChapter = Map.groupBy(
    catalog.topics,
    (topic) => topic.chapter_id,
  );
  const pageHref = (next: number) => answerHref({ ...location, page: next });
  return (
    <div className="practice-directory">
      <PageHeading title="Yanıtlar" visuallyHidden />
      <div className="study-entry-links">
        <Link className="text-link" href="/compare">
          Karşılaştırmalar →
        </Link>
      </div>
      <form
        action="/errors"
        method="get"
        className="study-filters"
        aria-label="Yanıtları süz"
      >
        <div className="field">
          <label htmlFor="answer-filter-topic">Konu</label>
          <select
            id="answer-filter-topic"
            name="topic"
            defaultValue={selected?.code ?? ""}
          >
            <option value="">Tüm konular</option>
            {catalog.chapters.map((chapter) => (
              <optgroup label={chapter.title} key={chapter.id}>
                {(topicsByChapter.get(chapter.id) ?? []).map((topic) => (
                  <option key={topic.code} value={topic.code}>
                    {topic.title}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="answer-filter-status">Sonuç</label>
          <select id="answer-filter-status" name="status" defaultValue={status}>
            {answerStatuses.map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <button className="button secondary" type="submit">
          <Search size={15} aria-hidden /> Göster
        </button>
      </form>
      {rows.length ? (
        <ol className="study-list answer-list">
          {rows.map((row) => (
            <li key={row.id}>
              <Link href={answerHref(location, row.id)}>
                <span>
                  {goals.get(
                    row.exercise.exercise_objectives[0]?.objective_id ?? "",
                  ) ?? "Alıştırma"}
                  <small>
                    {row.exercise.material_activity_kind === "closed"
                      ? "Çoktan seçmeli"
                      : "Yazılı yanıt"}{" "}
                    · <DateText value={row.submitted_at} />
                  </small>
                </span>
                <span className="study-row-meta">{attemptStatus(row)}</span>
                <ArrowRight size={15} aria-hidden />
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <Empty>
          {selected || status !== "all" || page > 1
            ? "Bu seçimde yanıt bulunamadı."
            : "Henüz bir alıştırma yanıtı kaydedilmedi."}{" "}
          {selected || status !== "all" || page > 1 ? (
            <Link className="text-link" href="/errors">
              Tüm yanıtlar
            </Link>
          ) : (
            <Link className="text-link" href="/practice">
              Alıştırmalar
            </Link>
          )}
        </Empty>
      )}
      {(page > 1 || hasMore) && (
        <nav className="practice-pagination" aria-label="Yanıt sayfaları">
          {page > 1 && (
            <Link className="text-link" href={pageHref(page - 1)}>
              Önceki sayfa
            </Link>
          )}
          <span>{page}. sayfa</span>
          {hasMore && (
            <Link className="text-link" href={pageHref(page + 1)}>
              Sonraki sayfa
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
