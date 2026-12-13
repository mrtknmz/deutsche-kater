import "server-only";
import { cache } from "react";
import { createHash } from "node:crypto";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbResult, ApiError } from "@/lib/validation/http";
import { topicCode } from "@/lib/validation/inputs";
import {
  buildDailyPlan,
  type PlanCandidate,
} from "@/lib/learning-engine/planner";
import { dayKey } from "@/lib/learning-engine/schedule";
import { dailyR19Goals } from "@/lib/r19/daily-plan";
import {
  catalogSchema,
  preferenceResultSchema,
  bundleSchema,
  dueSchema,
  nextSchema,
  errorSchema,
  simulationSetSchema,
  sectionSchema,
  publicTaskSchema,
  runSchema,
  safeAttemptSchema,
  planSchema,
  jsonValue,
  type DailyPlan,
} from "./types";
import type { ProductionAttempt } from "./types";
import { parseStoredGrade } from "@/lib/validation/inputs";
import {
  getR19Catalog,
  R19_CURRICULUM_ID,
  R19_EDITION_ID,
} from "@/lib/r19/source";

export const getCatalog = cache(async () => {
  const { db } = await getMember();
  return dbResult(
    await db.rpc("get_curriculum_overview"),
    z.array(catalogSchema),
  );
});
export const getPreferences = cache(async () => {
  const { db, userId } = await getMember();
  return dbResult(
    await db
      .from("study_preferences")
      .select(
        "curriculum_id,daily_minutes_target,preferred_study_time,exam_target_date,fast_track_enabled,fsp_region,current_goal,mastery_target,goethe_readiness_target",
      )
      .eq("user_id", userId)
      .single(),
    preferenceResultSchema,
  );
});
export const getBundle = cache(async (code: string) => {
  const { db } = await getMember();
  return dbResult(
    await db.rpc("get_objective_bundle", {
      p_topic_code: topicCode.parse(code),
    }),
    bundleSchema,
  );
});
export const getLatestProductionAttempt = cache(
  async (code: string): Promise<ProductionAttempt | null> => {
    const { db, userId } = await getMember();
    const exercise = dbResult(
      await db
        .from("exercises")
        .select("id")
        .eq("code", `${code}__MASTERY`)
        .maybeSingle(),
      z.object({ id: z.uuid() }).nullable(),
    );
    if (!exercise) return null;
    const attempt = dbResult(
      await db
        .from("exercise_attempts")
        .select(
          "id,response_text,confidence,grading_status,grading_feedback,request_id",
        )
        .eq("user_id", userId)
        .eq("exercise_id", exercise.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      z
        .object({
          id: z.number(),
          response_text: z.string(),
          confidence: z.number(),
          grading_status: z.string(),
          grading_feedback: jsonValue.nullable(),
          request_id: z.uuid().nullable(),
        })
        .nullable(),
    );
    if (!attempt) return null;
    let grade: ProductionAttempt["grade"] = null;
    if (
      attempt.grading_feedback &&
      typeof attempt.grading_feedback === "object" &&
      !Array.isArray(attempt.grading_feedback)
    ) {
      try {
        grade = parseStoredGrade(attempt.grading_feedback);
      } catch {
        /* Keep the attempt visible while treating malformed feedback as unavailable. */
      }
    }
    const protectedReview = grade
      ? dbResult(
          await db.rpc("get_mastery_protected_review", {
            p_topic_code: code,
          }),
          jsonValue.nullable(),
        )
      : null;
    return {
      id: attempt.id,
      response_text: attempt.response_text,
      confidence: attempt.confidence,
      grading_status: attempt.grading_status,
      request_id: attempt.request_id,
      grade,
      protectedReview,
    };
  },
);
export const getDue = cache(async () => {
  const { db } = await getMember();
  return dbResult(
    await db.rpc("get_due_reviews", { p_limit: 500 }),
    z.array(dueSchema),
  );
});
export const getNext = cache(async () => {
  const { db } = await getMember();
  return dbResult(
    await db.rpc("get_recommended_next_objectives", { p_limit: 30 }),
    z.array(nextSchema),
  );
});
export const getErrors = cache(async () => {
  const { db, userId } = await getMember();
  return dbResult(
    await db
      .from("user_error_state")
      .select(
        "error_type_id,objective_id,occurrence_count,last_seen_at,resolved_at,mastery_score,error_types(code,label,description),learning_objectives!inner(topic_code,title,material_edition_id)",
      )
      .eq("user_id", userId)
      .eq("learning_objectives.material_edition_id", R19_EDITION_ID)
      .order("last_seen_at", { ascending: false })
      .limit(150),
    z.array(errorSchema),
  );
});
export const getToday = cache(async (): Promise<DailyPlan> => {
  const { db, userId } = await getMember();
  const [source, preferences] = await Promise.all([
    getR19Catalog(),
    getPreferences(),
  ]);
  if (preferences.curriculum_id !== R19_CURRICULUM_ID || !source.topics.length)
    throw new ApiError(
      409,
      "MATERIAL_CHANGED",
      "Çalışma içeriği güncellendi. Sayfayı yenileyip devam edebilirsin.",
    );
  const signature = createHash("sha256")
    .update(
      JSON.stringify({
        edition: source.edition_id,
        target: preferences.daily_minutes_target,
        short: preferences.fast_track_enabled,
      }),
    )
    .digest("hex");
  const today = dayKey(new Date());
  const select =
    "id,plan_date,target_minutes,plan_preferences_sha256,rationale,daily_study_plan_items(id,item_order,activity_type,objective_id,planned_minutes,status,rationale)";
  const existing = dbResult(
    await db
      .from("daily_study_plans")
      .select(select)
      .eq("user_id", userId)
      .eq("plan_date", today)
      .eq("curriculum_id", R19_CURRICULUM_ID)
      .maybeSingle(),
    planSchema.nullable(),
  );
  if (existing?.plan_preferences_sha256 === signature) return existing;
  const [due, errors, states] = await Promise.all([
    getDue(),
    getErrors(),
    db
      .from("user_objective_state")
      .select("objective_id,status")
      .eq("user_id", userId)
      .then((result) =>
        dbResult(
          result,
          z.array(z.object({ objective_id: z.uuid(), status: z.string() })),
        ),
      ),
  ]);
  const { byCode, next } = dailyR19Goals(source.topics, states, errors);
  const candidates = (
    kind: PlanCandidate["kind"],
    minutes: number,
    items: { code: string }[],
    rationale: string,
  ): PlanCandidate[] =>
    items.flatMap((item) => {
      const objective = byCode.get(item.code);
      return objective
        ? [
            {
              id: objective.id,
              topicCode: objective.code,
              title: objective.title,
              kind,
              minutes,
              rationale,
            },
          ]
        : [];
    });
  const production = next.slice(0, 4);
  const plan = buildDailyPlan({
    target: preferences.daily_minutes_target,
    due: candidates(
      "review",
      8,
      due.map(({ topic_code: code }) => ({ code })),
      "Önceki alıştırmanın ardından bu ayrıntıya yeniden bakmanın zamanı geldi.",
    ),
    errors: candidates(
      "error_bank",
      8,
      errors
        .filter((e) => !e.resolved_at)
        .map((e) => ({ code: e.learning_objectives.topic_code })),
      "Önceki yanıtında üzerinde durabileceğimiz bir ayrıntı vardı.",
    ),
    next: candidates(
      "learn",
      preferences.fast_track_enabled ? 5 : 15,
      next.slice(0, 12),
      "Kitaptaki açıklama ve örneklerle birlikte çalışabileceğin bir konu.",
    ),
    transfer: candidates(
      "grammar_production",
      10,
      production,
      "Bu konuyu kendi Almanca cümlelerinle denemek isteyebilirsin.",
    ),
    assessments: [],
  });
  const admin = createAdminClient();
  dbResult(
    await admin.rpc("r19_save_daily_plan", {
      p_user_id: userId,
      p_plan_date: today,
      p_target: plan.target,
      p_items: plan.items,
      p_preferences_sha256: signature,
    }),
    z.uuid(),
  );
  return dbResult(
    await db
      .from("daily_study_plans")
      .select(select)
      .eq("user_id", userId)
      .eq("plan_date", today)
      .eq("curriculum_id", R19_CURRICULUM_ID)
      .single(),
    planSchema,
  );
});
export const getSimulationSets = cache(
  async (kind: "GOETHE_FULL" | "FSP_CASE") => {
    const { db } = await getMember();
    return dbResult(
      await db
        .from("simulation_sets")
        .select("id,code,title,kind,metadata,assessment_system_id")
        .eq("kind", kind)
        .order("code"),
      z.array(simulationSetSchema),
    );
  },
);
export async function getSimulation(code: string) {
  const { db, userId } = await getMember();
  const set = dbResult(
    await db
      .from("simulation_sets")
      .select("id,code,title,kind,metadata,assessment_system_id")
      .eq("code", code)
      .maybeSingle(),
    simulationSetSchema.nullable(),
  );
  if (!set) throw new ApiError(404, "NOT_FOUND", "Simülasyon bulunamadı.");
  const [sectionResult, taskResult, runResult] = await Promise.all([
    db
      .from("assessment_sections")
      .select(
        "id,code,name,section_order,duration_minutes,passing_score_percent",
      )
      .eq("assessment_system_id", set.assessment_system_id)
      .order("section_order"),
    db
      .from("simulation_tasks")
      .select("id,task_code,task_order,assessment_section_id,public_payload")
      .eq("simulation_set_id", set.id)
      .order("task_order"),
    db
      .from("assessment_runs")
      .select(
        "id,assessment_section_id,simulation_set_id,started_at,finished_at,deadline_at,percentage_score,timed",
      )
      .eq("user_id", userId)
      .eq("simulation_set_id", set.id)
      .order("runtime_sequence", { ascending: false })
      .limit(50),
  ]);
  const sections = dbResult(sectionResult, z.array(sectionSchema));
  const tasks = dbResult(taskResult, z.array(publicTaskSchema));
  const runs = dbResult(runResult, z.array(runSchema));
  const latestRuns = sections.flatMap((section) => {
    const run = runs.find((r) => r.assessment_section_id === section.id);
    return run ? [run] : [];
  });
  const attempts = latestRuns.length
    ? dbResult(
        await db
          .from("simulation_attempts")
          .select(
            "id,simulation_task_id,assessment_run_id,response_text,response_json,submitted_at",
          )
          .eq("user_id", userId)
          .in(
            "assessment_run_id",
            latestRuns.map((r) => r.id),
          ),
        z.array(safeAttemptSchema),
      )
    : [];
  return { set, sections, tasks, runs, attempts };
}
export async function getAssessmentHistory() {
  const { db, userId } = await getMember();
  return dbResult(
    await db
      .from("assessment_runs")
      .select(
        "id,assessment_section_id,simulation_set_id,started_at,finished_at,deadline_at,percentage_score,timed",
      )
      .eq("user_id", userId)
      .order("started_at", { ascending: false })
      .limit(100),
    z.array(runSchema),
  );
}
export async function getAttemptHistory() {
  const { db, userId } = await getMember();
  const schema = z.object({
    id: z.number(),
    submitted_at: z.string().nullable(),
    score: z.number().nullable(),
    is_correct: z.boolean().nullable(),
    grading_status: z.string(),
    model_provider: z.string().nullable(),
    model_name: z.string().nullable(),
    exercises: z.object({ code: z.string(), prompt_markdown: z.string() }),
  });
  return dbResult(
    await db
      .from("exercise_attempts")
      .select(
        "id,submitted_at,score,is_correct,grading_status,model_provider,model_name,exercises(code,prompt_markdown)",
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(60),
    z.array(schema),
  );
}
export async function getTutorTail(threadId?: string, editionId?: string) {
  const { db, userId } = await getMember();
  const threadSchema = z.object({
    id: z.uuid(),
    title: z.string().nullable(),
    summary: z.string().nullable(),
  });
  let query = db
    .from("tutor_threads")
    .select("id,title,summary")
    .eq("user_id", userId)
    .is("archived_at", null);
  if (threadId) query = query.eq("id", threadId);
  if (editionId) query = query.eq("material_edition_id", editionId);
  const thread = dbResult(
    await query
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    threadSchema.nullable(),
  );
  if (threadId && !thread)
    throw new ApiError(
      403,
      "THREAD_DENIED",
      "Bu konuşma sizin çalışma alanınızda değil.",
    );
  const messageSchema = z.object({
    id: z.number(),
    request_id: z.uuid().nullable(),
    role: z.enum(["user", "assistant"]),
    message_text: z.string().nullable(),
    message_json: z.unknown().nullable(),
  });
  const messages = thread
    ? dbResult(
        await db
          .from("tutor_messages")
          .select("id,request_id,role,message_text,message_json")
          .eq("user_id", userId)
          .eq("thread_id", thread.id)
          .match(editionId ? { material_edition_id: editionId } : {})
          .in("role", ["user", "assistant"])
          .order("id", { ascending: false })
          .limit(8),
        z.array(messageSchema),
      ).reverse()
    : [];
  return { thread, messages };
}
