import Link from "@/components/study-link";
import { Empty, PageHeading } from "@/components/ui";
import { R19Words } from "@/components/r19-words";
import { R19_EDITION_ID } from "@/lib/r19/source";
import { localStudyScope } from "@/lib/r19/local-scope";
import { foldedSearch } from "@/lib/r19/text";
import { queryValue, type PageQuery } from "@/lib/validation/page-query";
import { wordCard } from "@/lib/r19/personal-learning-types";
import {
  listLearningRecords,
  readLearningRecord,
} from "@/lib/r19/personal-learning-store";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<PageQuery>;
}) {
  const params = await searchParams,
    query = queryValue(params, "q").trim().slice(0, 100),
    rawPage = queryValue(params, "page"),
    due = queryValue(params, "due") === "1",
    key = queryValue(params, "key"),
    page = /^[1-9]\d{0,3}$/u.test(rawPage) ? Number(rawPage) : 1;
  const scope = await localStudyScope();
  const selected = /^w-[a-f0-9]{28}$/u.test(key) ? key : undefined;
  const result = selected
    ? {
        entries: [await readLearningRecord("word", selected, wordCard)],
        hasMore: false,
      }
    : await listLearningRecords("word", wordCard, {
        page,
        query: foldedSearch(query),
        dueAt: due ? new Date().toISOString() : undefined,
      });
  const href = (next: number) =>
    "/words?" +
    new URLSearchParams({
      ...(query ? { q: query } : {}),
      ...(due ? { due: "1" } : {}),
      page: String(next),
    });
  return (
    <div className="practice-directory">
      <PageHeading title="Kelimeler" visuallyHidden />
      <div className="personal-directory-tools">
        <nav className="personal-kind-filter" aria-label="Kelime seçimi">
          <Link
            href="/words"
            aria-current={!due && !selected ? "page" : undefined}
          >
            Tümü
          </Link>
          <Link href="/words?due=1" aria-current={due ? "page" : undefined}>
            Tekrar zamanı
          </Link>
        </nav>
        <Link className="button" href="/study?mode=words">
          Kelime çalış
        </Link>
      </div>
      <form
        action="/words"
        method="get"
        className="word-search"
        aria-label="Kelimelerde ara"
      >
        {due && <input type="hidden" name="due" value="1" />}
        <label className="sr-only" htmlFor="word-query">
          Kelime veya anlam ara
        </label>
        <input
          type="search"
          id="word-query"
          name="q"
          placeholder="Kelime veya anlam ara"
          defaultValue={query}
          maxLength={100}
        />
        <button className="button secondary">Ara</button>
      </form>
      {result.entries.some((r) => r.value) ? (
        <R19Words
          entries={result.entries}
          editionId={R19_EDITION_ID}
          scope={scope}
          selectedKey={selected}
        />
      ) : (
        <Empty>
          {selected
            ? "Bu ifade defterinden kaldırılmış."
            : query || due
              ? "Bu seçimde kelime bulunamadı."
              : "Henüz bir ifade eklenmedi. Dersin içinden bir kelime veya kısa bir ifade seçebilirsin."}{" "}
          <Link
            href={selected ? "/words" : "/curriculum"}
            className="text-link"
          >
            {selected ? "Tüm kelimeleri aç" : "Dersleri aç"}
          </Link>
        </Empty>
      )}
      {(page > 1 || result.hasMore) && (
        <nav className="practice-pagination" aria-label="Kelime sayfaları">
          {page > 1 && (
            <Link href={href(page - 1)} className="text-link">
              Önceki sayfa
            </Link>
          )}
          <span>{page}. sayfa</span>
          {result.hasMore && (
            <Link href={href(page + 1)} className="text-link">
              Sonraki sayfa
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
