import Link from "@/components/study-link";
import { notFound } from "next/navigation";
import { Check, ArrowUpRight } from "lucide-react";
import { PageHeading } from "@/components/ui";
import { getR19Catalog } from "@/lib/r19/source";

export default async function Page({
  params,
}: {
  params: Promise<{ chapterId: string }>;
}) {
  const { chapterId } = await params;
  if (!/^r19-c\d{2}$/.test(chapterId)) notFound();
  const catalog = await getR19Catalog();
  const chapter = catalog.chapters.find((c) => c.id === chapterId);
  if (!chapter) notFound();
  const topics = catalog.topics.filter((t) => t.chapter_id === chapterId);
  return (
    <>
      <nav className="breadcrumbs" aria-label="Ders yolu">
        <Link href="/curriculum">Ders</Link>
        <span>›</span>
        <span>{String(chapter.order).padStart(2, "0")}</span>
      </nav>
      <PageHeading
        eyebrow={`BÖLÜM ${String(chapter.order).padStart(2, "0")}`}
        title={chapter.title}
      >
        <span lang="de">{chapter.de_title}</span>
      </PageHeading>
      <div className="study-entry-links">
        <Link className="text-link" href={`/study?chapter=${chapter.id}`}>
          Bu bölümü çalış →
        </Link>
      </div>
      <section className="card">
        <ol className="r19-topic-list">
          {topics.map((topic) => (
            <li key={topic.id}>
              <Link href={`/learn/${topic.code}`}>
                <span>
                  <strong>{topic.title}</strong>
                  <small lang="de">{topic.de_title}</small>
                </span>
                {topic.read_at ? (
                  <Check size={18} aria-label="Okundu" />
                ) : (
                  <ArrowUpRight size={18} aria-hidden />
                )}
              </Link>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
