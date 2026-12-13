import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import type { MemberClient } from "@/lib/supabase/server";
import { ApiError } from "@/lib/validation/http";
import { getR19Practice, materialResult, R19_EDITION_ID } from "./source";
import { contentHash, r19NodeId, r19ObjectiveCode } from "./types";

const reference = z.object({
  node_id: z.uuid(),
  source_sha256: contentHash,
  quote: z.string().min(1),
});
const metadata = z.object({
  id: z.uuid(),
  material_source_refs: z.array(reference).min(1).max(30),
  exercise_objectives: z
    .array(
      z.object({
        learning_objectives: z.object({ topic_code: r19ObjectiveCode }),
      }),
    )
    .length(1),
});
/** Member/RLS and the active edition are checked before any trusted capture or grading. */
export async function checkedR19Activity(
  editionId: string,
  code: string,
  hash: string,
) {
  if (editionId !== R19_EDITION_ID)
    throw new ApiError(
      409,
      "MATERIAL_CHANGED",
      "Alıştırma güncellendi. Sayfayı yenileyip devam edebilirsin.",
    );
  const { db } = await getMember();
  const row = materialResult(
    await db
      .from("exercises")
      .select(
        "id,material_source_refs,exercise_objectives(learning_objectives(topic_code))",
      )
      .eq("code", code)
      .eq("material_edition_id", editionId)
      .eq("is_published", true)
      .maybeSingle(),
    metadata.nullable(),
  );
  if (!row)
    throw new ApiError(
      409,
      "MATERIAL_CHANGED",
      "Alıştırma güncellendi. Sayfayı yenileyebilirsin.",
    );
  const practice = await getR19Practice(
    row.exercise_objectives[0]!.learning_objectives.topic_code,
  );
  const item = practice.exercises.find(
    (exercise) =>
      exercise.id === row.id &&
      exercise.code === code &&
      exercise.content_sha256 === hash,
  );
  if (!item || practice.eligibility.unlock_state === "LOCKED")
    throw new ApiError(
      409,
      "MATERIAL_CHANGED",
      "Bu alıştırma şu anda yüklenemiyor. Sayfayı yenileyebilirsin.",
    );
  return { item, practice, references: row.material_source_refs };
}

/** Complete, hash-checked source nodes and the authored criterion; no retired lesson or secret answer fallback. */
export async function r19FeedbackReference(
  activity: Awaited<ReturnType<typeof checkedR19Activity>>,
  db: MemberClient,
) {
  const [nodesResult, goalResult] = await Promise.all([
    db
      .from("material_nodes")
      .select("id,source_id,markdown,source_sha256")
      .eq("edition_id", R19_EDITION_ID)
      .in(
        "id",
        activity.references.map((ref) => ref.node_id),
      ),
    db
      .from("learning_objectives")
      .select("scope_tr,success_criterion_tr")
      .eq("id", activity.practice.objective.id)
      .eq("material_edition_id", R19_EDITION_ID)
      .single(),
  ]);
  const nodes = materialResult(
    nodesResult,
    z.array(
      z.object({
        id: z.uuid(),
        source_id: r19NodeId,
        markdown: z.string(),
        source_sha256: contentHash,
      }),
    ),
  );
  const criterion = materialResult(
    goalResult,
    z.object({ scope_tr: z.string(), success_criterion_tr: z.string() }),
  );
  if (
    activity.references.some(
      (ref) =>
        !nodes.some(
          (node) =>
            node.id === ref.node_id &&
            node.source_sha256 === ref.source_sha256 &&
            node.markdown.includes(ref.quote) &&
            createHash("sha256").update(node.markdown).digest("hex") ===
              node.source_sha256,
        ),
    ) ||
    nodes.reduce((n, node) => n + node.markdown.length, 0) > 40000
  )
    throw new ApiError(
      503,
      "MATERIAL_INTEGRITY",
      "Alıştırmanın açıklaması şu anda yüklenemiyor. Yanıtın korunuyor.",
    );
  return {
    outcome: activity.practice.objective.outcome,
    ...criterion,
    assessment: activity.practice.objective.assessment,
    passages: nodes.map((node) => node.markdown),
  };
}
