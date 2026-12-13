import { ArrowRight, Bookmark, NotebookPen, Search } from "lucide-react";
import Link from "@/components/study-link";
import { DateText, Empty, PageHeading } from "@/components/ui";
import { getPersonalAnnotations } from "@/lib/r19/personal";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; q?: string; page?: string }>;
}) {
  const query = await searchParams;
  const kind =
    query.kind === "notes" || query.kind === "bookmarks"
      ? query.kind
      : undefined;
  const q = typeof query.q === "string" ? query.q.trim().slice(0, 100) : "";
  const page =
    typeof query.page === "string" && /^[1-9]\d{0,3}$/u.test(query.page)
      ? Number(query.page)
      : 1;
  const result = await getPersonalAnnotations({ kind, query: q, page });
  const href = (nextKind: typeof kind, nextPage = 1) => {
    const params = new URLSearchParams();
    if (nextKind) params.set("kind", nextKind);
    if (q) params.set("q", q);
    if (nextPage > 1) params.set("page", String(nextPage));
    return "/notes" + (params.size ? "?" + params : "");
  };
  return (
    <div className="practice-directory personal-directory">
      <PageHeading title="Notlarım" visuallyHidden />
      <div className="personal-directory-tools">
        <nav className="personal-kind-filter" aria-label="Kayıt türü">
          <Link
            href={href(undefined)}
            aria-current={!kind ? "page" : undefined}
          >
            Tümü
          </Link>
          <Link
            href={href("bookmarks")}
            aria-current={kind === "bookmarks" ? "page" : undefined}
          >
            Yer imleri
          </Link>
          <Link
            href={href("notes")}
            aria-current={kind === "notes" ? "page" : undefined}
          >
            Notlar
          </Link>
        </nav>
        <form
          action="/notes"
          method="get"
          className="personal-note-search"
          aria-label="Notlarında ara"
        >
          {kind && <input type="hidden" name="kind" value={kind} />}
          <label className="sr-only" htmlFor="personal-note-query">
            Not metninde ara
          </label>
          <input
            id="personal-note-query"
            type="search"
            name="q"
            placeholder="Not metninde ara"
            defaultValue={q}
            maxLength={100}
          />
          <button className="button secondary" aria-label="Notlarda ara">
            <Search size={16} aria-hidden />
          </button>
        </form>
      </div>
      {result.entries.length ? (
        <ul className="personal-entry-list">
          {result.entries.map((entry) => {
            const anchor = entry.sourceId ? "#" + entry.sourceId : "";
            const editor = `/learn/${entry.topicCode}?note=${encodeURIComponent(entry.sourceId)}${anchor}`;
            return (
              <li key={entry.topicCode + ":" + entry.sourceId}>
                <Link
                  className="personal-entry-link"
                  href={`/learn/${entry.topicCode}${anchor}`}
                >
                  {entry.bookmarked ? (
                    <Bookmark size={17} aria-label="Yer imi" />
                  ) : (
                    <NotebookPen size={17} aria-hidden />
                  )}
                  <span>
                    <strong>{entry.title}</strong>
                    <small>
                      {entry.sourceId ? "Ders içindeki bölüm" : "Dersin tamamı"}
                    </small>
                  </span>
                  <ArrowRight size={16} aria-hidden />
                </Link>
                {entry.note && (
                  <p className="personal-entry-excerpt">
                    {entry.note.length > 260
                      ? entry.note.slice(0, 257).trimEnd() + "…"
                      : entry.note}
                  </p>
                )}
                <div className="personal-entry-footer">
                  <span>
                    <DateText value={entry.updatedAt} />
                  </span>
                  <Link className="text-link" href={editor}>
                    {entry.note ? "Notu aç" : "Not ekle"}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty>
          {q || kind || page > 1
            ? "Bu seçimde kayıt bulunamadı."
            : "Henüz not veya yer imi eklenmedi."}{" "}
          <Link className="text-link" href="/curriculum">
            Derslere dön
          </Link>
        </Empty>
      )}
      {(page > 1 || result.hasMore) && (
        <nav className="practice-pagination" aria-label="Not sayfaları">
          {page > 1 && (
            <Link className="text-link" href={href(kind, page - 1)}>
              Önceki sayfa
            </Link>
          )}
          <span>{page}. sayfa</span>
          {result.hasMore && (
            <Link className="text-link" href={href(kind, page + 1)}>
              Sonraki sayfa
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
