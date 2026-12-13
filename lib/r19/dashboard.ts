import "server-only";
import { cache } from "react";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { getR19Catalog, materialResult, R19_EDITION_ID } from "./source";
import { r19TopicCode } from "./types";

const practiceState = z.object({
  objective_id: z.uuid(),
  status: z.string(),
  attempts_count: z.number().int().nonnegative(),
  next_review_at: z.string().nullable(),
});

export const getR19TopicPracticeState = cache(async (topicCode: string) => {
  const catalog = await getR19Catalog();
  const topic = catalog.topics.find((item) => item.code === topicCode);
  if (!topic?.objectives.length) return [];
  const { db, userId } = await getMember();
  const states = materialResult(
    await db
      .from("user_objective_state")
      .select("objective_id,status,attempts_count,next_review_at")
      .eq("user_id", userId)
      .in(
        "objective_id",
        topic.objectives.map((goal) => goal.id),
      ),
    z.array(practiceState),
  );
  const now = Date.now();
  return states.map(
    ({ objective_id, attempts_count, status, next_review_at }) => ({
      objective_id,
      attempts_count,
      due:
        status !== "suspended" &&
        next_review_at !== null &&
        Date.parse(next_review_at) <= now,
    }),
  );
});

export const getLastR19OpenedTopic = cache(async () => {
  const { db, userId } = await getMember();
  const recent = materialResult(
    await db
      .from("user_material_reading")
      .select("topic:material_topics!inner(topic_code)")
      .eq("user_id", userId)
      .eq("edition_id", R19_EDITION_ID)
      .not("last_opened_at", "is", null)
      .order("last_opened_at", { ascending: false })
      .order("topic_id", { ascending: true })
      .limit(1)
      .maybeSingle(),
    z.object({ topic: z.object({ topic_code: r19TopicCode }) }).nullable(),
  );
  return recent?.topic.topic_code;
});
