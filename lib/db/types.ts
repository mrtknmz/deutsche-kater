import { z } from "zod";
import type { Grade } from "@/lib/validation/inputs";

export const jsonValue: z.ZodType<Json> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValue),
    z.record(z.string(), jsonValue),
  ]),
);
export type Json =
  string | number | boolean | null | Json[] | { [key: string]: Json };
const time = z.string().nullable();
export const eligibilitySchema = z.object({
  topic_code: z.string(),
  unlock_state: z.enum(["OPEN", "OPEN_WITH_REVIEW", "LOCKED", "MASTERED"]),
  own_status: z.string().nullable(),
  own_mastery: z.number(),
  mastery_threshold: z.number(),
  blocker_count: z.number(),
  weak_prerequisite_count: z.number(),
  blockers: z.array(
    z.object({
      topic_code: z.string(),
      title: z.string(),
      mastery: z.number(),
      weight: z.number(),
    }),
  ),
  weak_prerequisites: z.array(
    z.object({
      topic_code: z.string(),
      title: z.string(),
      mastery: z.number(),
      weight: z.number(),
    }),
  ),
});
export type EligibilityResult = z.infer<typeof eligibilitySchema>;
export const catalogSchema = z.object({
  id: z.uuid(),
  topic_code: z.string(),
  title: z.string(),
  phase_code: z.string(),
  phase_name: z.string(),
  phase_order: z.number(),
  module_code: z.string(),
  module_name: z.string(),
  module_order: z.number(),
  objective_order: z.number(),
  cefr_target: z.string().nullable(),
  skills: z.string(),
  unlock_state: z.enum(["OPEN", "OPEN_WITH_REVIEW", "LOCKED", "MASTERED"]),
  mastery_score: z.number(),
  first_seen_at: time,
  next_review_at: time,
});
export type Objective = z.infer<typeof catalogSchema>;
export const stateSchema = z.object({
  user_id: z.uuid(),
  objective_id: z.uuid(),
  status: z.string(),
  mastery_score: z.number(),
  attempts_count: z.number(),
  correct_count: z.number(),
  streak_correct: z.number(),
  first_seen_at: time,
  first_unlocked_at: time,
  first_mastered_at: time,
  last_attempt_at: time,
  last_review_at: time,
  next_review_at: time,
  current_review_step: z.number().nullable(),
  updated_at: z.string(),
});
export const preferenceResultSchema = z.object({
  curriculum_id: z.uuid(),
  daily_minutes_target: z.number(),
  preferred_study_time: time,
  exam_target_date: time,
  fast_track_enabled: z.boolean(),
  fsp_region: z.string(),
  current_goal: z.string(),
  mastery_target: z.number(),
  goethe_readiness_target: z.number(),
});
export type Preferences = z.infer<typeof preferenceResultSchema>;
export const exerciseSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  prompt_markdown: z.string(),
  instructions_tr: z.string().nullable(),
  options: z.array(
    z.object({ option_order: z.number(), option_text: z.string() }),
  ),
});
export type Exercise = z.infer<typeof exerciseSchema>;
export type ProductionAttempt = {
  id: number;
  response_text: string;
  confidence: number;
  grading_status: string;
  request_id: string | null;
  grade: Grade | null;
  protectedReview?: Json | null;
};
export const bundleSchema = z.object({
  objective: catalogSchema,
  eligibility: eligibilitySchema,
  content: z.array(z.object({ code: z.string(), structured_body: jsonValue })),
  exercises: z.array(exerciseSchema),
  state: stateSchema.nullable(),
  profile: z
    .object({ code: z.string(), offsets: z.array(z.number()) })
    .nullable(),
});
export type ObjectiveBundle = z.infer<typeof bundleSchema>;
export const dueSchema = z.object({
  topic_code: z.string(),
  title: z.string(),
  status: z.string(),
  mastery_score: z.number(),
  next_review_at: z.string(),
  days_overdue: z.number(),
});
export const nextSchema = z.object({
  topic_code: z.string(),
  title: z.string(),
  phase_code: z.string(),
  module_name: z.string(),
  current_mastery: z.number(),
  error_pressure: z.number(),
  priority_rank: z.number(),
});
export const errorSchema = z.object({
  error_type_id: z.uuid(),
  objective_id: z.uuid(),
  occurrence_count: z.number(),
  last_seen_at: time,
  resolved_at: time,
  mastery_score: z.number(),
  error_types: z.object({
    code: z.string(),
    label: z.string(),
    description: z.string().nullable(),
  }),
  learning_objectives: z.object({ topic_code: z.string(), title: z.string() }),
});
export type ErrorState = z.infer<typeof errorSchema>;
export const simulationSetSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  title: z.string(),
  kind: z.string(),
  metadata: z.record(z.string(), jsonValue),
  assessment_system_id: z.uuid(),
});
export type SimulationSet = z.infer<typeof simulationSetSchema>;
export const sectionSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  section_order: z.number(),
  duration_minutes: z.number(),
  passing_score_percent: z.number().nullable(),
});
export type Section = z.infer<typeof sectionSchema>;
export const publicTaskSchema = z.object({
  id: z.uuid(),
  task_code: z.string(),
  task_order: z.number(),
  assessment_section_id: z.uuid(),
  public_payload: z.record(z.string(), jsonValue),
});
export type SimulationTask = z.infer<typeof publicTaskSchema>;
export const runSchema = z.object({
  id: z.uuid(),
  assessment_section_id: z.uuid().nullable(),
  simulation_set_id: z.uuid().nullable(),
  started_at: z.string(),
  finished_at: time,
  deadline_at: time,
  percentage_score: z.number().nullable(),
  timed: z.boolean(),
});
export type AssessmentRun = z.infer<typeof runSchema>;
export const safeAttemptSchema = z.object({
  id: z.uuid(),
  simulation_task_id: z.uuid(),
  assessment_run_id: z.uuid().nullable(),
  response_text: time,
  response_json: jsonValue,
  submitted_at: time,
});
export type SafeSimulationAttempt = z.infer<typeof safeAttemptSchema>;
export const planItemSchema = z.object({
  id: z.uuid(),
  item_order: z.number(),
  activity_type: z.string(),
  objective_id: z.uuid().nullable(),
  planned_minutes: z.number(),
  status: z.string(),
  rationale: time,
});
export const planSchema = z.object({
  id: z.uuid(),
  plan_date: z.string(),
  target_minutes: z.number(),
  plan_preferences_sha256: z.string().nullable(),
  rationale: time,
  daily_study_plan_items: z.array(planItemSchema),
});
export type DailyPlan = z.infer<typeof planSchema>;
