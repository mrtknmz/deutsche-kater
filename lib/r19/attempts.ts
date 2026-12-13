import "server-only";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import type {
  LatestPracticeResults,
  R19AttemptOutcome,
} from "./attempt-outcome";
import { materialResult, R19_EDITION_ID } from "./source";
import { r19FeedbackSchema, r19TopicCode, type R19Practice } from "./types";

const storedFeedback = r19FeedbackSchema.extend({
  assessmentDimension: z
    .enum(["supporting_knowledge", "formative_response"])
    .optional(),
});
const statuses = z.enum(["pending", "grading", "graded", "failed"]);
const kinds = z.enum(["closed", "open_feedback"]);
const rowSummary = z.object({
  id: z.number().int().positive(),
  submitted_at: z.iso.datetime({ offset: true }),
  is_correct: z.boolean().nullable(),
  grading_status: statuses,
});
const outcomeRow = rowSummary.extend({
  response_json: z.unknown(),
  grading_feedback: z.unknown(),
  material_content_sha256: z.string(),
});
const detailRow = outcomeRow.extend({
  response_text: z.string().nullable(),
  exercise_id: z.uuid(),
});
const goalRef = z.object({ objective_id: z.uuid() });
const listRow = rowSummary.extend({
  exercise: z.object({
    code: z.string(),
    material_activity_kind: kinds,
    exercise_objectives: z.array(goalRef).min(1),
  }),
});
const answerDetail = detailRow.extend({
  exercise: listRow.shape.exercise,
});

const detailFields =
  "id,exercise_id,submitted_at,is_correct,grading_status,response_text,response_json,grading_feedback,material_content_sha256" as const;
const listFields =
  "id,submitted_at,is_correct,grading_status,exercise:exercises!inner(code,material_activity_kind,exercise_objectives!inner(objective_id))" as const;
const answerFields =
  "id,exercise_id,submitted_at,is_correct,grading_status,response_text,response_json,grading_feedback,material_content_sha256,exercise:exercises!inner(code,material_activity_kind,exercise_objectives!inner(objective_id))" as const;

export const answerStatuses = [
  ["all", "Tümü"],
  ["correct", "Doğru"],
  ["incorrect", "Yanlış"],
  ["pending", "Yorum bekleyen"],
] as const;
type AnswerStatus = (typeof answerStatuses)[number][0];

function answerStatus(value: unknown): AnswerStatus {
  return value === "correct" || value === "incorrect" || value === "pending"
    ? value
    : "all";
}

export function answerFilters(raw: {
  topic?: unknown;
  status?: unknown;
  page?: unknown;
}) {
  const topic = r19TopicCode.safeParse(raw.topic);
  return {
    topic: topic.success ? topic.data : undefined,
    status: answerStatus(raw.status),
    page:
      typeof raw.page === "string" && /^\d{1,4}$/.test(raw.page)
        ? Math.max(1, Number(raw.page))
        : 1,
  };
}

export function answerHref(
  { topic, status, page }: ReturnType<typeof answerFilters>,
  attemptId?: number,
) {
  const query = new URLSearchParams();
  if (topic) query.set("topic", topic);
  if (status !== "all") query.set("status", status);
  if (page > 1) query.set("page", String(page));
  return (
    "/errors" +
    (attemptId === undefined ? "" : "/" + attemptId) +
    (query.size ? "?" + query : "")
  );
}

export function canRequestFeedback(
  row: z.infer<typeof detailRow>,
  kind: z.infer<typeof kinds>,
) {
  return (
    kind === "open_feedback" &&
    row.is_correct === null &&
    row.grading_status !== "graded" &&
    Boolean(row.response_text?.trim())
  );
}

export function attemptStatus(row: z.infer<typeof rowSummary>) {
  if (row.is_correct === true) return "Doğru";
  if (row.is_correct === false) return "Yanlış";
  if (row.grading_status === "graded") return "Yorumlandı";
  if (row.grading_status === "failed") return "Yorum tamamlanmadı";
  return "Yorum bekliyor";
}

export function selectedOption(row: z.infer<typeof outcomeRow>) {
  const parsed = z
    .object({ selected_option_order: z.number().int().positive() })
    .safeParse(row.response_json);
  return parsed.success ? parsed.data.selected_option_order : null;
}

export function savedOutcome(
  row: z.infer<typeof outcomeRow>,
  countsTowardPractice: boolean,
): R19AttemptOutcome | null {
  const details = z
    .object({ explanation_tr: z.string().nullable().optional() })
    .safeParse(row.response_json);
  const feedback = storedFeedback.safeParse(row.grading_feedback);
  if (row.is_correct !== null) {
    const alternate = z
      .object({ explanationTr: z.string() })
      .safeParse(row.grading_feedback);
    return {
      saved: true,
      attemptId: row.id,
      isCorrect: row.is_correct,
      explanationTr:
        (details.success && details.data.explanation_tr) ||
        (feedback.success && feedback.data.summaryTr) ||
        (alternate.success && alternate.data.explanationTr) ||
        "",
      countsTowardPractice,
    };
  }
  if (row.grading_status !== "graded" || !feedback.success) return null;
  return {
    saved: true,
    attemptId: row.id,
    pending: false,
    feedback: r19FeedbackSchema.strip().parse(feedback.data),
  };
}

const pageSize = 20;
export async function getAnswerPage(
  status: AnswerStatus,
  page: number,
  objectiveIds?: string[],
) {
  if (objectiveIds?.length === 0) return { rows: [], hasMore: false };
  const { db, userId } = await getMember();
  let request = db
    .from("exercise_attempts")
    .select(listFields)
    .eq("user_id", userId)
    .eq("material_edition_id", R19_EDITION_ID)
    .not("submitted_at", "is", null);
  if (status === "correct" || status === "incorrect")
    request = request.eq("is_correct", status === "correct");
  if (status === "pending")
    request = request.is("is_correct", null).neq("grading_status", "graded");
  if (objectiveIds)
    request = request.in(
      "exercise.exercise_objectives.objective_id",
      objectiveIds,
    );
  const start = (page - 1) * pageSize;
  const rows = materialResult(
    await request
      .order("submitted_at", { ascending: false })
      .order("id", { ascending: false })
      .range(start, start + pageSize),
    z.array(listRow),
  );
  return { rows: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
}

export async function getAnswerDetail(id: number) {
  const { db, userId } = await getMember();
  return materialResult(
    await db
      .from("exercise_attempts")
      .select(answerFields)
      .eq("user_id", userId)
      .eq("material_edition_id", R19_EDITION_ID)
      .eq("id", id)
      .not("submitted_at", "is", null)
      .maybeSingle(),
    answerDetail.nullable(),
  );
}

export async function getLatestPracticeResults(
  practice: R19Practice,
): Promise<LatestPracticeResults> {
  const { db, userId } = await getMember();
  const recent = await Promise.all(
    practice.exercises.map(async (item) => {
      const row = materialResult(
        await db
          .from("exercise_attempts")
          .select(detailFields)
          .eq("user_id", userId)
          .eq("material_edition_id", R19_EDITION_ID)
          .eq("exercise_id", item.id)
          .eq("material_content_sha256", item.content_sha256)
          .not("submitted_at", "is", null)
          .order("submitted_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(1)
          .maybeSingle(),
        detailRow.nullable(),
      );
      return [
        item.code,
        row && {
          id: row.id,
          outcome: savedOutcome(
            row,
            practice.objective.assessment.closed_counts_toward_practice_state,
          ),
          status: attemptStatus(row),
          canRequestFeedback: canRequestFeedback(row, item.kind),
        },
      ] as const;
    }),
  );
  return Object.fromEntries(recent);
}
