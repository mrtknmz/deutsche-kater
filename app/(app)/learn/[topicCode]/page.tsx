import { createHash } from "node:crypto";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "@/components/study-link";
import { PageHeading } from "@/components/ui";
import { R19Reader } from "@/components/r19-reader";
import { R19StudyTools } from "@/components/r19-study-tools";
import { getR19Catalog } from "@/lib/r19/source";
import { getLessonNarration } from "@/lib/r19/narration-source";
import { R19Narration } from "@/components/r19-narration";
import { getMember } from "@/lib/auth/member";
import { r19TopicCode } from "@/lib/r19/types";
import { localStudyScope } from "@/lib/r19/local-scope";
import { sourceText } from "@/lib/r19/text";
import { R19OfflineTools } from "@/components/r19-offline-tools";
import { readyTimeline } from "@/lib/audio/ready-timeline";
import { R19ReaderControls } from "@/components/r19-reader-controls";
import { comparisonsForTopic } from "@/lib/r19/comparison-content";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ topicCode: string }>;
  searchParams: Promise<{ note?: string }>;
}) {
  const { topicCode } = await params;
  if (!r19TopicCode.safeParse(topicCode).success) notFound();
  const catalog = await getR19Catalog();
  const current = catalog.topics.find((t) => t.code === topicCode);
  if (!current) notFound();
  const [{ topic, planId }, { userId }, personalScope, query] =
    await Promise.all([
      getLessonNarration(topicCode),
      getMember(),
      localStudyScope(),
      searchParams,
    ]);
  const playbackScope = createHash("sha256")
    .update("r19-lesson-position:" + userId)
    .digest("hex")
    .slice(0, 24);
  const chapter = catalog.chapters.find((c) => c.id === current.chapter_id)!;
  const index = catalog.topics.findIndex((t) => t.code === topicCode);
  const previous = catalog.topics[index - 1];
  const next = catalog.topics[index + 1];
  const recording = readyTimeline(planId);
  const recordingId = recording?.guideSha256 ? recording.assetId : undefined;
  return (
    <div className="r19-lesson">
      <nav className="breadcrumbs" aria-label="Ders yolu">
        <Link href="/curriculum">Ders</Link>
        <span aria-hidden>›</span>
        <Link href={`/masterbook/${chapter.id}`}>
          Bölüm {String(chapter.order).padStart(2, "0")} · {chapter.title}
        </Link>
      </nav>
      <R19Narration
        key={recordingId ?? planId}
        editionId={topic.edition_id}
        topicCode={topic.code}
        planId={planId}
        playbackScope={playbackScope}
        recordingId={recordingId}
        heading={
          <PageHeading title={topic.title}>
            <span lang="de">{topic.de_title}</span>
          </PageHeading>
        }
      />
      <R19OfflineTools
        topicCode={topic.code}
        scope={personalScope}
        audioReady={!!recording}
        planId={planId}
        recordingId={recordingId}
      />
      <R19StudyTools
        editionId={topic.edition_id}
        topic={current}
        key={topic.id}
        personalScope={personalScope}
        noteAnchors={topic.nodes
          .filter((node) => node.kind !== "thematicBreak")
          .map((node) => ({
            id: node.id,
            label: sourceText(node.tree)
              .replace(/\s+/gu, " ")
              .trim()
              .slice(0, 95),
          }))}
        initialNoteSource={
          query.note === "" ||
          topic.nodes.some((node) => node.id === query.note)
            ? query.note
            : undefined
        }
      >
        <R19ReaderControls scope={personalScope} />
        <R19Reader topic={topic} catalog={catalog} />
      </R19StudyTools>
      <details className="r19-goals">
        <summary>Öğrenme hedefleri</summary>
        <ul>
          {topic.objectives.map((goal) => (
            <li key={goal.id}>
              <Link
                className="text-link"
                href={`/practice?goal=${goal.code}&topic=${topic.code}`}
              >
                {goal.outcome} →
              </Link>
            </li>
          ))}
        </ul>
      </details>
      <p className="r19-tutor-link study-entry-links">
        {comparisonsForTopic(topic.code).length > 0 && (
          <Link className="text-link" href={`/compare?topic=${topic.code}`}>
            Karşılaştırmalar →
          </Link>
        )}
        <Link className="text-link" href={`/study?topic=${topic.code}`}>
          Bu konuyu çalış →
        </Link>
        <Link className="text-link" href={`/tutor?topic=${topic.code}`}>
          Öğretmene sor
        </Link>
      </p>
      <nav className="r19-next" aria-label="Konular arasında gezinme">
        {previous && (
          <Link
            className="button secondary r19-next-back"
            href={`/learn/${previous.code}`}
          >
            <ArrowLeft size={17} aria-hidden />
            <span>{previous.title}</span>
          </Link>
        )}
        <Link
          className="button secondary r19-next-forward"
          href={next ? `/learn/${next.code}` : "/curriculum"}
        >
          <span>{next ? next.title : "Bölümlere dön"}</span>
          <ArrowRight size={17} aria-hidden />
        </Link>
      </nav>
    </div>
  );
}
