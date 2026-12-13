import { z } from "zod";
import { eligibilitySchema, jsonValue } from "@/lib/db/types";

export const r19TopicCode = z.string().regex(/^R19-T-\d{3}$/);
export const r19ObjectiveCode = z.string().regex(/^R19-O-\d{3}$/);
export const r19NodeId = z.string().regex(/^r19-t\d{3}-n\d{3}$/);
export const contentHash = z.string().regex(/^[a-f0-9]{64}$/);
const topicId = z.string().regex(/^r19-t\d{3}$/);
const time = z.string().nullable();
export const selfAssessment = z.enum(["new", "working", "comfortable"]);

export const r19AssessmentSchema = z.object({
  profile_id: z.enum([
    "FORM_MEANING",
    "LEXICAL_CONTEXT",
    "READING_INTERPRETATION",
    "WRITTEN_COMMUNICATION",
    "SPOKEN_INTERACTION",
  ]),
  allowed_tasks: z.array(z.string().min(1)).min(1),
  closed_evidence_dimension: z.string(),
  closed_counts_toward_practice_state: z.boolean(),
  open_feedback_only: z.literal(true),
  review_profile: z.enum(["R-GRAM", "R-LEX", "R-SKILL"]),
});
const goalSummary = z.object({
  id: z.uuid(),
  code: r19ObjectiveCode,
  title: z.string(),
});
export const r19CatalogSchema = z.object({
  edition_id: z.uuid(),
  chapters: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      de_title: z.string(),
      order: z.number().int().positive(),
    }),
  ),
  topics: z.array(
    z.object({
      id: topicId,
      code: r19TopicCode,
      anchor: z.string().min(1),
      chapter_id: z.string(),
      title: z.string(),
      de_title: z.string(),
      order: z.number().int().positive(),
      pdf_page_start: z.number().int().positive(),
      read_at: time,
      self_assessment: selfAssessment.nullable(),
      objectives: z.array(goalSummary),
    }),
  ),
});
export type R19Catalog = z.infer<typeof r19CatalogSchema>;
export type R19CatalogTopic = R19Catalog["topics"][number];
export type R19ReaderCatalog = {
  topics: Pick<R19CatalogTopic, "anchor" | "code">[];
};

export const r19DiagramSchema = z.object({
  kind: z.enum([
    "sentence_bracket",
    "object_order",
    "location_goal",
    "timeline",
    "ownership",
    "passive",
  ]),
  anchor: z.string().min(1),
  title: z.string(),
  caption: z.string(),
  labels: z.array(z.string()),
  boxes: z.array(z.object({ label: z.string(), value: z.string() })).min(1),
  pdf_page: z.number().int().positive(),
  after_node_id: r19NodeId,
  topic_id: topicId,
});
export type R19Diagram = z.infer<typeof r19DiagramSchema>;
export const r19NodeSchema = z
  .object({
    id: r19NodeId,
    order: z.number().int().positive(),
    kind: z.enum([
      "paragraph",
      "heading",
      "list",
      "table",
      "blockquote",
      "thematicBreak",
    ]),
    leading: z.string(),
    markdown: z.string(),
    tree: z.record(z.string(), jsonValue),
    source_sha256: contentHash,
  })
  .refine((node) => node.tree.type === node.kind, {
    message: "Source node type mismatch",
  });
export type R19Node = z.infer<typeof r19NodeSchema>;
export const r19TopicSchema = z.object({
  edition_id: z.uuid(),
  id: topicId,
  code: r19TopicCode,
  title: z.string(),
  de_title: z.string(),
  anchor: z.string().min(1),
  chapter_id: z.string(),
  pdf_page_start: z.number().int().positive(),
  body_markdown: z.string(),
  body_sha256: contentHash,
  trailing: z.string(),
  nodes: z.array(r19NodeSchema).min(1),
  diagrams: z.array(r19DiagramSchema),
  objectives: z.array(
    goalSummary.extend({
      outcome: z.string(),
      assessment: r19AssessmentSchema,
    }),
  ),
});
export type R19Topic = z.infer<typeof r19TopicSchema>;
export const r19SearchHit = z.object({
  topic_code: r19TopicCode,
  topic_title: z.string(),
  source_node_id: r19NodeId,
  fragment: z.string().min(1),
  excerpt: z.string(),
  score: z.number(),
});
export const r19SearchSchema = z.array(r19SearchHit).max(20);
export const r19ProgressSchema = z.object({
  edition_id: z.uuid(),
  topics_total: z.number().int().nonnegative(),
  topics_read: z.number().int().nonnegative(),
  self_assessed_topics: z.number().int().nonnegative(),
  objectives_total: z.number().int().nonnegative(),
  practice_objectives_measured: z.number().int().nonnegative(),
  due_reviews: z.number().int().nonnegative(),
  practice_objectives_available: z.number().int().nonnegative(),
});

export const r19ExerciseSchema = z.object({
  id: z.uuid(),
  code: z.string().min(1),
  kind: z.enum(["closed", "open_feedback"]),
  content_sha256: contentHash,
  prompt_markdown: z.string(),
  instructions_tr: z.string().nullable(),
  options: z.array(
    z.object({
      option_order: z.number().int().positive(),
      option_text: z.string(),
    }),
  ),
});
export type R19Exercise = z.infer<typeof r19ExerciseSchema>;
export const r19PracticeSchema = z.object({
  edition_id: z.uuid(),
  objective: goalSummary.extend({
    outcome: z.string(),
    assessment: r19AssessmentSchema,
  }),
  eligibility: eligibilitySchema,
  topics: z.array(z.object({ code: r19TopicCode, title: z.string() })),
  exercises: z.array(r19ExerciseSchema),
  profile: z
    .object({ code: z.string(), offsets: z.array(z.number()) })
    .nullable(),
});
export type R19Practice = z.infer<typeof r19PracticeSchema>;

const readingBase = { editionId: z.uuid(), topicCode: r19TopicCode };
export const r19ReadingInput = z.discriminatedUnion("event", [
  z.object({ ...readingBase, event: z.literal("opened") }).strict(),
  z.object({ ...readingBase, event: z.literal("read") }).strict(),
  z
    .object({
      ...readingBase,
      event: z.literal("self_assessed"),
      selfAssessment,
    })
    .strict(),
]);
export const r19ReadingResult = z.object({
  topic_code: r19TopicCode,
  read_at: time,
  self_assessment: selfAssessment.nullable(),
});
export const r19ClosedInput = z
  .object({
    editionId: z.uuid(),
    exerciseCode: z.string().min(1).max(150),
    contentHash,
    option: z.number().int().positive(),
    confidence: z.number().int().min(1).max(4),
    responseMs: z.number().int().nonnegative().max(3600000).nullable(),
    requestId: z.uuid(),
  })
  .strict();
export const r19OpenInput = z
  .object({
    editionId: z.uuid(),
    exerciseCode: z.string().min(1).max(150),
    contentHash,
    response: z.string().trim().min(3).max(12000),
    confidence: z.number().int().min(1).max(4),
    requestId: z.uuid(),
    retryOf: z.number().int().positive().nullable().default(null),
  })
  .strict();
export const r19FeedbackSchema = z
  .object({
    summaryTr: z.string().trim().min(1).max(12000),
    strengthsTr: z.array(z.string()).max(12),
    suggestionsTr: z.array(z.string()).max(12),
    correctedText: z.string().max(12000).nullable(),
    errors: z
      .array(
        z.object({
          typeCode: z.string(),
          excerpt: z.string(),
          correctedForm: z.string(),
          explanationTr: z.string(),
          severity: z.number().int().min(1).max(3),
        }),
      )
      .max(40),
    retryRequired: z.boolean(),
  })
  .strict();
export type R19Feedback = z.infer<typeof r19FeedbackSchema>;
