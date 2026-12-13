import Link from "@/components/study-link";
import { Empty, PageHeading } from "@/components/ui";
import { unifiedSearch } from "@/lib/r19/unified-search";
import { queryValue, type PageQuery } from "@/lib/validation/page-query";
import {
  searchKind,
  searchKinds,
  searchHref,
  groupSearchHits,
  searchCoverageNotice,
  type SearchPayload,
} from "@/lib/r19/unified-search-types";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<PageQuery>;
}) {
  const p = await searchParams,
    q = queryValue(p, "q").trim().slice(0, 100),
    kind = searchKind.safeParse(queryValue(p, "kind")).data ?? "all",
    rawPage = queryValue(p, "page"),
    page = /^\d{1,4}$/u.test(rawPage)
      ? Math.min(2000, Math.max(1, Number(rawPage)))
      : 1;
  const data: Pick<SearchPayload, "hits" | "hasMore" | "unavailable"> =
    q.length >= 2
      ? await unifiedSearch(q, kind, page)
      : { hits: [], hasMore: false };
  return (
    <div className="personal-search">
      <PageHeading title="Ara" visuallyHidden />
      <form
        className="word-search"
        action="/search"
        aria-label="Ders ve kayıtlarında ara"
      >
        <label className="field">
          <span>Arama</span>
          <input
            type="search"
            name="q"
            defaultValue={q}
            minLength={2}
            maxLength={100}
            placeholder="Ders, not, kelime veya konuşma"
            required
          />
        </label>
        {kind !== "all" && <input type="hidden" name="kind" value={kind} />}
        <button className="button secondary">Ara</button>
      </form>
      <nav className="search-filters" aria-label="Sonuç türü">
        {searchKinds.map(([value, label]) => (
          <Link
            key={value}
            href={searchHref(q, value)}
            aria-current={value === kind ? "page" : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      {q.length >= 2 ? (
        <>
          {data.unavailable && (
            <p className="alert" role="status">
              {searchCoverageNotice(data.unavailable)}
            </p>
          )}
          {data.hits.length ? (
            searchKinds
              .filter(([k]) => k !== "all")
              .map(([value, label]) => {
                const hits = data.hits.filter((h) => h.kind === value);
                return hits.length ? (
                  <section className="search-result-group" key={value}>
                    <div className="search-group-heading">
                      <h2>{label}</h2>
                      {kind === "all" && (
                        <Link className="text-link" href={searchHref(q, value)}>
                          {value === "book"
                            ? "Tüm ders sonuçları"
                            : "Tüm sonuçlar"}{" "}
                          →
                        </Link>
                      )}
                    </div>
                    <ul className="search-hit-list">
                      {value === "book"
                        ? groupSearchHits(hits).map((group) => (
                            <li
                              className="search-lesson-result"
                              key={group.key}
                            >
                              <h3>
                                <Link href={group.href}>{group.title}</Link>
                              </h3>
                              <ul className="search-passage-list">
                                {group.hits.map((h) => (
                                  <li key={h.key}>
                                    <Link
                                      href={h.href}
                                      aria-label={
                                        group.title +
                                        ". " +
                                        (h.excerpt || "Dersi aç")
                                      }
                                    >
                                      <p>{h.excerpt || "Dersi aç"}</p>
                                    </Link>
                                  </li>
                                ))}
                              </ul>
                            </li>
                          ))
                        : hits.map((h) => (
                            <li key={h.key}>
                              <Link href={h.href}>
                                <strong>{h.title}</strong>
                                {h.kind === "note" && (
                                  <span className="search-hit-kind">
                                    {h.hasNote ? "Not" : "Yer imi"}
                                    {h.hasNote && h.bookmarked
                                      ? " · Yer imi"
                                      : ""}
                                  </span>
                                )}
                                <p>{h.excerpt}</p>
                                <span className="sr-only">Aç</span>
                              </Link>
                            </li>
                          ))}
                    </ul>
                  </section>
                ) : null;
              })
          ) : (
            <Empty>
              {data.unavailable
                ? "Aranabilen bölümlerde eşleşme bulunamadı."
                : "Bu aramada sonuç bulunamadı."}
            </Empty>
          )}
          {kind !== "all" && (page > 1 || data.hasMore) && (
            <nav className="practice-pagination" aria-label="Arama sayfaları">
              {page > 1 && (
                <Link
                  className="text-link"
                  href={searchHref(q, kind, page - 1)}
                >
                  Önceki sayfa
                </Link>
              )}
              <span>{page}. sayfa</span>
              {data.hasMore && (
                <Link
                  className="text-link"
                  href={searchHref(q, kind, page + 1)}
                >
                  Sonraki sayfa
                </Link>
              )}
            </nav>
          )}
        </>
      ) : q ? (
        <p className="muted">En az iki karakterle arayabilirsin.</p>
      ) : null}
    </div>
  );
}
