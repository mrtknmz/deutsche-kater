import { z } from "zod";

export const topicCode = z
  .string()
  .regex(/^[A-Z0-9]+-[A-Z0-9]+-\d{3}$/)
  .max(40);
export const taskCode = z
  .string()
  .regex(/^(GOE|FSP)-FULL-\d{2}-[A-Z0-9-]+$/)
  .max(80);
export const setCode = z.string().regex(/^(GOE|FSP)-FULL-\d{2}$/);
export const sectionCode = z.enum([
  "LESEN",
  "HOEREN",
  "SCHREIBEN",
  "SPRECHEN",
  "ARZT_PATIENT",
  "DOKUMENTATION",
  "ARZT_ARZT",
]);
export const modeSchema = z.enum(["learn", "exam", "chat"]);
export const loginSchema = z
  .object({ email: z.email().max(254), password: z.string().min(1).max(256) })
  .strict();
export const mcqSchema = z
  .object({
    exerciseCode: z
      .string()
      .regex(/^[A-Z0-9_-]+$/)
      .max(100),
    option: z.number().int().min(1).max(12),
    confidence: z.number().int().min(1).max(4),
    responseMs: z.number().int().min(0).max(7_200_000),
    requestId: z.uuid(),
  })
  .strict();
export const productionSchema = z
  .object({
    topicCode,
    response: z.string().trim().min(3).max(12000),
    confidence: z.number().int().min(1).max(4),
    requestId: z.uuid(),
    retryOf: z.number().int().positive().optional(),
  })
  .strict();
export const simulationSchema = z
  .object({
    taskCode,
    runId: z.uuid(),
    selectedAnswer: z.string().trim().min(1).max(2000).optional(),
    response: z.string().trim().min(3).max(16000).optional(),
  })
  .strict()
  .refine(
    (v) => Boolean(v.selectedAnswer) !== Boolean(v.response),
    "Exactly one response is required",
  );
export const startSectionSchema = z
  .object({ setCode, sectionCode, newAttempt: z.boolean().default(false) })
  .strict();
export const finishSectionSchema = z.object({ runId: z.uuid() }).strict();
export const reviewSchema = z.object({ taskCode, runId: z.uuid() }).strict();
export const simulationAudioSchema = z
  .object({ taskCode, runId: z.uuid() })
  .strict();
export const ttsSchema = z
  .object({
    text: z.string().trim().min(1).max(4096),
    locale: z.enum(["de-DE", "tr-TR"]),
  })
  .strict();
export const tutorSchema = z
  .object({
    editionId: z.uuid().optional(),
    message: z.string().trim().min(1).max(6000),
    mode: modeSchema,
    topicCode: topicCode.optional(),
    threadId: z.uuid().optional(),
    requestId: z.uuid(),
  })
  .strict();
export const preferenceValues = z.object({
  daily_minutes_target: z.number().int().min(10).max(720),
  preferred_study_time: z
    .string()
    .regex(/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/)
    .or(z.literal(""))
    .nullable(),
  fast_track_enabled: z.boolean(),
});
export const preferenceSchema = preferenceValues
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export const translationSchema = z
  .object({
    text: z.string().trim().min(1).max(2000),
    source: z.enum(["tr", "de"]),
    target: z.enum(["tr", "de"]),
  })
  .strict()
  .refine((value) => value.source !== value.target, {
    message: "Kaynak ve hedef dili farklı olmalı.",
  });

export const gradeSchema = z
  .object({
    overallResult: z.enum([
      "strong",
      "developing",
      "retry",
      "insufficient_evidence",
    ]),
    criterionScores: z
      .array(
        z
          .object({
            code: z.string().max(80),
            score: z.number().min(0).max(100),
            evidence: z.string().max(1200),
          })
          .strict(),
      )
      .min(1)
      .max(12),
    errors: z
      .array(
        z
          .object({
            typeCode: z.string().max(80),
            excerpt: z.string().max(1000),
            correctedForm: z.string().max(1000),
            explanationTr: z.string().min(10).max(2500),
            severity: z.number().int().min(1).max(3),
          })
          .strict(),
      )
      .max(12),
    explanationTr: z.string().min(10).max(5000),
    retryRequired: z.boolean(),
    retryTask: z.string().min(3).max(2000),
  })
  .strict();
export type Grade = z.infer<typeof gradeSchema>;

/** Stored feedback includes an internal deterministic score that is not part of the public grade contract. */
export function parseStoredGrade(value: unknown): Grade {
  const publicGrade =
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).filter(
            ([key]) => key !== "deterministicPerformance",
          ),
        )
      : value;
  return gradeSchema.parse(publicGrade);
}
export type PreferencesInput = z.infer<typeof preferenceSchema>;
