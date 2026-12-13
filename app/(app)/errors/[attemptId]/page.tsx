import { notFound } from "next/navigation";
import Link from "@/components/study-link";
import { DateText, PageHeading } from "@/components/ui";
import { Markdown } from "@/components/markdown";
import { R19AttemptFeedback } from "@/components/r19-attempt-feedback";
import { R19FeedbackRetry } from "@/components/r19-feedback-retry";
import {
  answerFilters,
  answerHref,
  attemptStatus,
  canRequestFeedback,
  getAnswerDetail,
  savedOutcome,
  selectedOption,
} from "@/lib/r19/attempts";
import { getR19Catalog, getR19Practice } from "@/lib/r19/source";
import { R19TargetedWork } from "@/components/r19-targeted-work";
import { localStudyScope } from "@/lib/r19/local-scope";
import { R19_EDITION_ID } from "@/lib/r19/source";
import {
  readHistoricalActivity,
  historicalQuestionText,
} from "@/lib/r19/activity-history";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ attemptId: string }>;
  searchParams: Promise<{ topic?: string; status?: string; page?: string }>;
}) {
  const { attemptId } = await params;
  if (
    !/^[1-9]\d{0,15}$/.test(attemptId) ||
    !Number.isSafeInteger(Number(attemptId))
  )
    notFound();
  const attempt = await getAnswerDetail(Number(attemptId));
  if (!attempt) notFound();
  const [catalog, query] = await Promise.all([getR19Catalog(), searchParams]);
  const filters = answerFilters(query);
  const returnTopic = catalog.topics.find((t) => t.code === filters.topic);
  const ref = attempt.exercise.exercise_objectives[0]?.objective_id;
  const topic = catalog.topics.find((item) =>
    item.objectives.some((goal) => goal.id === ref),
  );
  const goal = topic?.objectives.find((item) => item.id === ref);
  if (!goal) notFound();
  const practice = await getR19Practice(goal.code);
  const currentItem = practice.exercises.find(
    (entry) =>
      entry.id === attempt.exercise_id &&
      entry.content_sha256 === attempt.material_content_sha256,
  );
  const item =
    currentItem ??
    (await readHistoricalActivity(
      attempt.exercise_id,
      attempt.material_content_sha256,
    ));
  if (!item) notFound();
  const selected = item.options.find(
    (option) => option.option_order === selectedOption(attempt),
  );
  const outcome = savedOutcome(
    attempt,
    practice.objective.assessment.closed_counts_toward_practice_state,
  );
  const canRetry =
    !!currentItem && !outcome && canRequestFeedback(attempt, item.kind);
  return (
    <div className="practice-directory">
      <nav className="breadcrumbs" aria-label="Yanıt yolu">
        <Link href={answerHref({ ...filters, topic: returnTopic?.code })}>
          Yanıtlar
        </Link>
      </nav>
      <PageHeading title={goal.title}>
        {!canRetry && <>{attemptStatus(attempt)} · </>}
        <DateText value={attempt.submitted_at} />
      </PageHeading>
      <article className="card r19-activity">
        <Markdown>
          {currentItem ? item.prompt_markdown : historicalQuestionText(item)}
        </Markdown>
        {(selected || attempt.response_text) && (
          <section className="section-space">
            <h2>Yanıtın</h2>
            <p className="preserve-lines" lang="de">
              {selected?.option_text ?? attempt.response_text}
            </p>
          </section>
        )}
        {outcome ? (
          <R19AttemptFeedback result={outcome} />
        ) : canRetry ? (
          <R19FeedbackRetry
            key={attempt.id}
            attemptId={attempt.id}
            pendingLabel={
              attempt.grading_status === "failed"
                ? "Bu yanıt için yorum tamamlanmadı."
                : "Bu yanıtın yorumu henüz hazır değil."
            }
          />
        ) : (
          <p className="muted">
            {!currentItem
              ? "Yanıtın korunuyor. Güncel sorudan devam edebilirsin."
              : attempt.grading_status === "failed"
                ? "Bu yanıt için yorum tamamlanmadı."
                : "Bu yanıtın yorumu henüz hazır değil."}
          </p>
        )}
      </article>
      {currentItem && (
        <R19TargetedWork
          key={attempt.id}
          editionId={R19_EDITION_ID}
          scope={await localStudyScope()}
          attemptId={attempt.id}
        />
      )}
      <Link
        className="text-link"
        href={`/practice?goal=${goal.code}${topic ? "&topic=" + topic.code : ""}`}
      >
        {currentItem ? "Alıştırmaya dön" : "Güncel alıştırmaya geç"}
      </Link>
    </div>
  );
}
