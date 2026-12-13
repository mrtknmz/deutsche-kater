import "server-only";
import { z } from "zod";
import { getMember, type AuthenticatedMember } from "@/lib/auth/member";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError } from "@/lib/validation/http";
import { materialResult, R19_EDITION_ID } from "./source";
import {
  personalRecord,
  type LearningKind,
  type PersonalRecord,
} from "./personal-learning-types";

const row = z.object({
  kind: personalRecord.shape.kind,
  record_key: z.string(),
  value: z.unknown().nullable(),
  revision: z.number(),
  updated_at: z.string(),
});
function decode<T>(
  value: z.infer<typeof row>,
  schema: z.ZodType<T>,
): PersonalRecord<T> {
  return {
    kind: value.kind,
    key: value.record_key,
    revision: value.revision,
    updatedAt: value.updated_at,
    value: value.value === null ? null : schema.parse(value.value),
  };
}
export async function readLearningRecord<T>(
  kind: LearningKind,
  key: string,
  schema: z.ZodType<T>,
  member?: AuthenticatedMember,
): Promise<PersonalRecord<T>> {
  const { db, userId } = member ?? (await getMember());
  const found = materialResult(
    await db
      .from("r19_personal_learning")
      .select("kind,record_key,value,revision,updated_at")
      .eq("user_id", userId)
      .eq("material_edition_id", R19_EDITION_ID)
      .eq("kind", kind)
      .eq("record_key", key)
      .maybeSingle(),
    row.nullable(),
  );
  return found
    ? decode(found, schema)
    : { kind, key, value: null, revision: 0, updatedAt: "" };
}
export async function listLearningRecords<T>(
  kind: LearningKind,
  schema: z.ZodType<T>,
  options: {
    limit?: number;
    page?: number;
    query?: string;
    dueAt?: string;
    originAttemptId?: number;
    followupPracticeTask?: string;
    topicCodes?: string[];
    objectiveCodes?: string[];
    status?: "active";
    orderByDue?: boolean;
  } = {},
  member?: AuthenticatedMember,
) {
  const { db, userId } = member ?? (await getMember());
  const size = Math.min(2000, options.limit ?? 20),
    start = ((options.page ?? 1) - 1) * size;
  let q = db
    .from("r19_personal_learning")
    .select("kind,record_key,value,revision,updated_at")
    .eq("user_id", userId)
    .eq("material_edition_id", R19_EDITION_ID)
    .eq("kind", kind)
    .not("value", "is", null);
  if (options.query)
    q = q.ilike(
      "value->>searchText",
      "%" + options.query.replace(/[\\%_]/gu, "\\$&") + "%",
    );
  if (options.dueAt)
    q = q.lte(
      kind === "word" ? "value->>nextReviewAt" : "value->>dueAt",
      options.dueAt,
    );
  if (options.originAttemptId)
    q = q.eq("value->>originAttemptId", String(options.originAttemptId));
  if (kind === "workspace" && options.followupPracticeTask)
    q = q
      .like("record_key", "followup-practice:%")
      .eq("value->>taskKey", options.followupPracticeTask);
  if (options.topicCodes)
    q = q.in("value->source->>topicCode", options.topicCodes);
  if (options.objectiveCodes)
    q = q.in("value->>objectiveCode", options.objectiveCodes);
  if (options.status) q = q.eq("value->>status", options.status);
  if (options.orderByDue)
    q = q.order("value->>nextReviewAt", { ascending: true });
  const rows = materialResult(
    await q
      .order("updated_at", { ascending: false })
      .order("record_key")
      .range(start, start + size),
    z.array(row),
  );
  return {
    entries: rows.slice(0, size).map((r) => decode(r, schema)),
    hasMore: rows.length > size,
  };
}
export type LearningChange = {
  kind: LearningKind;
  key: string;
  expectedRevision: number;
  value: unknown | null;
};
export async function createLearningCommitter(member?: AuthenticatedMember) {
  const { userId } = member ?? (await getMember());
  const admin = createAdminClient();
  return async (changes: LearningChange[]) => {
    const result = await admin.rpc("r19_commit_personal_learning", {
      p_user_id: userId,
      p_edition_id: R19_EDITION_ID,
      p_changes: changes,
    });
    if (result.error?.code === "PT409")
      throw new ApiError(
        409,
        "PERSONAL_RECORD_CHANGED",
        "Kayıt başka bir yerde güncellendi. Yazdıkların burada duruyor; güncel kaydı açarak devam edebilirsin.",
      );
    return materialResult(result, z.array(personalRecord));
  };
}
export async function commitLearning(
  changes: LearningChange[],
  member?: AuthenticatedMember,
) {
  return (await createLearningCommitter(member))(changes);
}
