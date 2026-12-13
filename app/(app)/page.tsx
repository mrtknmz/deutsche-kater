import Link from "@/components/study-link";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChartNoAxesCombined,
  PencilLine,
} from "lucide-react";
import { getDue } from "@/lib/db/queries";
import { getLastR19OpenedTopic } from "@/lib/r19/dashboard";
import { getR19Catalog } from "@/lib/r19/source";
import { Progress } from "@/components/ui";

const chapterNumber = (order: number) => String(order).padStart(2, "0");

export default async function Page() {
  const [catalog, due, recentCode] = await Promise.all([
    getR19Catalog(),
    getDue(),
    getLastR19OpenedTopic(),
  ]);
  const unread = catalog.topics.find((topic) => !topic.read_at);
  const recent = catalog.topics.find((topic) => topic.code === recentCode);
  const current = recent ?? unread;
  const chapter = catalog.chapters.find(
    (item) => item.id === current?.chapter_id,
  );
  const read = catalog.topics.filter((topic) => topic.read_at).length;
  const chapters = Map.groupBy(catalog.topics, (item) => item.chapter_id);
  const shortcuts = [
    {
      href: "/today",
      title: "Bugün",
      detail: due.length
        ? due.length + " hedef tekrar bekliyor"
        : "Günün çalışma planı",
      Icon: CalendarDays,
    },
    {
      href: "/practice",
      title: "Alıştırmalar",
      detail: "Bölüm ve konuya göre",
      Icon: PencilLine,
    },
    {
      href: "/progress",
      title: "İlerleme",
      detail: read + " / " + catalog.topics.length + " konu okundu",
      Icon: ChartNoAxesCombined,
    },
  ];

  return (
    <div className="dk-home">
      <h1 className="sr-only">Ana sayfa</h1>
      <div className="dk-home-work">
        <section className="dk-current" aria-labelledby="next-topic">
          <div className="dk-current-top">
            <p>
              {recent ? "Kaldığın yer" : unread ? "Sıradaki ders" : "Dersler"}
            </p>
            {chapter && <span>Bölüm {chapterNumber(chapter.order)}</span>}
          </div>
          <div className="dk-current-topic">
            <h2 id="next-topic">{current?.title ?? "Tüm konular okundu"}</h2>
            {current && <p lang="de">{current.de_title}</p>}
          </div>
          <div className="dk-current-foot">
            <Link
              className="button"
              href={current ? "/learn/" + current.code : "/curriculum"}
            >
              {current ? "Dersi aç" : "Derslere dön"}{" "}
              <ArrowRight size={17} aria-hidden />
            </Link>
            {chapter && (
              <Link
                className="dk-current-link"
                href={"/masterbook/" + chapter.id}
              >
                {chapter.title}
              </Link>
            )}
          </div>
          {recent && unread && unread.code !== recent.code && (
            <Link className="dk-next-topic" href={`/learn/${unread.code}`}>
              <span>
                <small>Sıradaki ders</small>
                {unread.title}
              </span>
              <ArrowUpRight size={16} aria-hidden />
            </Link>
          )}
        </section>

        <section className="dk-work-rail" aria-labelledby="dk-work-heading">
          <h2 id="dk-work-heading">Çalışma alanı</h2>
          <ul>
            {shortcuts.map(({ href, title, detail, Icon }) => (
              <li key={href}>
                <Link href={href}>
                  <Icon size={18} strokeWidth={1.6} aria-hidden />
                  <span>
                    {title}
                    <small>{detail}</small>
                  </span>
                  <ArrowUpRight size={15} aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
          <Progress
            value={read}
            max={catalog.topics.length}
            label="Okunan konular"
          />
        </section>
      </div>

      <section
        className="dk-chapter-index"
        aria-labelledby="dk-chapters-heading"
      >
        <div className="dk-section-heading">
          <h2 id="dk-chapters-heading">Bölümler</h2>
          <Link className="text-link" href="/curriculum">
            Tüm bölümler <ArrowRight size={16} aria-hidden />
          </Link>
        </div>
        <ol>
          {catalog.chapters.slice(0, 3).map((item) => (
            <li key={item.id}>
              <Link href={"/masterbook/" + item.id}>
                <span className="dk-chapter-counter" aria-hidden>
                  {chapterNumber(item.order)}
                </span>
                <span className="dk-chapter-title">{item.title}</span>
                <small lang="de">{item.de_title}</small>
                <span className="dk-chapter-footer">
                  {(chapters.get(item.id) ?? []).length} konu{" "}
                  <ArrowUpRight size={17} aria-hidden />
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
