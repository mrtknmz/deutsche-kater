import Link from "@/components/study-link";
import { notFound } from "next/navigation";
import { PageHeading, Empty } from "@/components/ui";
import { R19PracticeActivities } from "@/components/r19-practice";
import { PracticeDirectory } from "@/components/practice-directory";
import { getR19Practice } from "@/lib/r19/source";
import { getLatestPracticeResults } from "@/lib/r19/attempts";
import { r19ObjectiveCode } from "@/lib/r19/types";
import { ApiError } from "@/lib/validation/http";
import { localStudyScope } from "@/lib/r19/local-scope";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const string = (key: string) => {
    const value = params[key];
    return typeof value === "string" ? value : undefined;
  };
  const goal = string("goal");
  if (!goal)
    return (
      <PracticeDirectory
        chapterId={string("chapter")}
        topicCode={string("topic")}
        query={string("q")}
        page={string("page")}
      />
    );
  if (!r19ObjectiveCode.safeParse(goal).success) notFound();
  const practice = await getR19Practice(goal).catch((error: unknown) => {
    if (error instanceof ApiError && error.code === "INVALID_MATERIAL_REQUEST")
      notFound();
    throw error;
  });
  const [latest, draftScope] = await Promise.all([
    getLatestPracticeResults(practice),
    localStudyScope(),
  ]);
  const originTopic = practice.topics.find(
    (topic) => topic.code === string("topic"),
  );
  return (
    <>
      <nav className="breadcrumbs" aria-label="Alıştırma yolu">
        <Link href="/practice">Alıştırmalar</Link>
        {originTopic && (
          <>
            <span aria-hidden="true">›</span>
            <Link href={`/practice?topic=${originTopic.code}`}>
              {originTopic.title}
            </Link>
          </>
        )}
      </nav>
      <PageHeading title={practice.objective.title} />
      <nav className="r19-tutor-sources" aria-label="İlgili dersler">
        {practice.topics.map((topic) => (
          <Link
            className="text-link"
            key={topic.code}
            href={`/learn/${topic.code}`}
          >
            {topic.title} →
          </Link>
        ))}
      </nav>
      <div className="section-space">
        {practice.exercises.length ? (
          <R19PracticeActivities
            practice={practice}
            latest={latest}
            draftScope={draftScope}
          />
        ) : (
          <Empty>Bu konu için henüz alıştırma yok.</Empty>
        )}
      </div>
      <p>
        <Link className="text-link" href="/practice">
          Tüm alıştırmalar
        </Link>
      </p>
    </>
  );
}
