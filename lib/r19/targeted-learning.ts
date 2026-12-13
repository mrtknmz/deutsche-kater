import "server-only";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import type { MemberClient } from "@/lib/supabase/server";
import { ApiError } from "@/lib/validation/http";
import { getAnswerDetail } from "./attempts";
import { checkedR19Activity, r19FeedbackReference } from "./practice";
import {
  readR19Catalog,
  readR19Topic,
  getR19Topic,
  materialResult,
  R19_EDITION_ID,
} from "./source";
import { r19NodeId } from "./types";
import { sourceText, normalizedSourceText } from "./text";
import {
  followupReply,
  followupTask,
  formativeNote,
  type FollowupPreparation,
  type FollowupSubmission,
  type StudySource,
} from "./personal-learning-types";
import {
  commitLearning,
  createLearningCommitter,
  listLearningRecords,
  readLearningRecord,
  type LearningChange,
} from "./personal-learning-store";
import { personalLearningTool } from "./personal-learning-ai";
import { learningSignature } from "./word-learning";

const generatedTask = z.object({
  explanationTr: z.string().min(10).max(4500),
  questions: z.array(z.string().min(10).max(2000)).length(2),
});
const connectorNote =
  " Use grammar names only as supported by the passage and example. When deshalb or trotzdem links ideas from inside a main clause in the supplied material, call it a bağlayıcı zarf or ana cümle ögesi, not a bağlaç. Keep V2 tied to the main clause and to the position of the finite verb, not to where every subject must go. For a simple weil clause say where the finite verb is in this example or this ordinary construction; do not say it must be last in every weil clause or use her zaman. The R19 corpus distinguishes special verb groups, so keep the explanation within the supplied example. Use natural Turkish and address the learner consistently as sen.";
const leaseMs = 130_000;
const preparationLease = z.object({
  taskKey: z.uuid(),
  state: z.enum(["preparing", "retryable", "ready"]),
  expiresAt: z.iso.datetime(),
});
const leaseKeyFor = (attemptId: number) => "followup-prepare:" + attemptId;
const pending: FollowupPreparation = { task: null, preparation: "preparing" };
const retryable: FollowupPreparation = { task: null, preparation: "retryable" };

async function followupSnapshot(attemptId: number) {
  const [listed, lease] = await Promise.all([
    listLearningRecords("followup", followupTask, {
      limit: 1,
      originAttemptId: attemptId,
    }),
    readLearningRecord("workspace", leaseKeyFor(attemptId), preparationLease),
  ]);
  let task = listed.entries[0] ?? null;
  if (!task && lease.value?.state === "ready") {
    // The list read may have happened just before the atomic completion.
    const completed = await readLearningRecord(
      "followup",
      lease.value.taskKey,
      followupTask,
    );
    if (completed.value?.originAttemptId !== attemptId)
      throw new ApiError(
        503,
        "FOLLOWUP_UNAVAILABLE",
        "Kaydedilen çalışma şu anda açılamadı.",
      );
    task = completed;
  }
  const outcome: FollowupPreparation = task
    ? { task, preparation: "ready" }
    : lease.value?.state === "preparing" &&
        Date.parse(lease.value.expiresAt) > Date.now()
      ? pending
      : lease.value
        ? retryable
        : { task: null, preparation: "idle" };
  return { outcome, lease };
}

export async function getFollowupPreparation(attemptId: number) {
  return (await followupSnapshot(attemptId)).outcome;
}

async function generateFollowup(
  attemptId: number,
  original: NonNullable<Awaited<ReturnType<typeof getAnswerDetail>>>,
  activity: Awaited<ReturnType<typeof checkedR19Activity>>,
  db: MemberClient,
  signal: AbortSignal,
) {
  const reference = await r19FeedbackReference(activity, db);
  const nodes = materialResult(
    await db
      .from("material_nodes")
      .select("source_id,source_sha256")
      .eq("edition_id", R19_EDITION_ID)
      .in(
        "id",
        activity.references.map((r) => r.node_id),
      ),
    z.array(z.object({ source_id: r19NodeId, source_sha256: z.string() })),
  );
  const catalog = await readR19Catalog(db);
  const refs: StudySource[] = [];
  for (const node of nodes) {
    const code = "R19-T-" + node.source_id.slice(5, 8);
    const topic = await readR19Topic(db, code);
    const source = topic.nodes.find(
      (n) => n.id === node.source_id && n.source_sha256 === node.source_sha256,
    );
    if (!source)
      throw new ApiError(
        409,
        "MATERIAL_CHANGED",
        "Kaynak güncellendi. Sayfayı yenileyebilirsin.",
      );
    refs.push({
      topicCode: code,
      sourceId: node.source_id,
      sourceHash: node.source_sha256,
      quote: normalizedSourceText(sourceText(source.tree)),
    });
  }
  if (
    !refs.length ||
    !catalog.topics.some((t) => t.code === refs[0]?.topicCode)
  )
    throw new ApiError(
      503,
      "MATERIAL_INTEGRITY",
      "Açıklamanın kaynağı şu anda açılamadı.",
    );
  const originalOption =
    original.response_json &&
    typeof original.response_json === "object" &&
    "selected_option_order" in original.response_json
      ? Number(original.response_json.selected_option_order)
      : null;
  const response =
    original.response_text ??
    activity.item.options.find((o) => o.option_order === originalOption)
      ?.option_text ??
    "";
  const task = await personalLearningTool(
    "r19_targeted_practice",
    generatedTask,
    {
      reference,
      originalQuestion: activity.item.prompt_markdown,
      learnerResponse: response,
      wasCorrect: original.is_correct,
      previousFeedback: original.grading_feedback,
    },
    "Explain the relevant grammar or meaning in natural Turkish first. Do not invent an error: wasCorrect=true means the saved answer was correct; wasCorrect=null means no authoritative correctness judgment exists. Prepare two distinct short open German-production tasks applying the SAME learning objective to DIFFERENT situations and vocabulary. Neither task may repeat the original question or the other task. One is for now and one for delayed transfer. No multiple choice, no answer key, no proficiency score. The learner should produce their own short German sentence. Make each task self-contained and state the situation in friendly conversational Turkish as a question to the learner, not a formal imperative. Do not use kurunuz, yazınız, uygulayınız or şablon headings." +
      connectorNote,
    signal,
    (v) =>
      normalizedSourceText(v.questions[0]!) !==
        normalizedSourceText(v.questions[1]!) &&
      v.questions.every(
        (q) =>
          normalizedSourceText(q) !==
          normalizedSourceText(activity.item.prompt_markdown),
      ),
  );
  return followupTask.parse({
    ...task,
    source: refs[0],
    sourceRefs: refs,
    originAttemptId: attemptId,
    objectiveCode: activity.practice.objective.code,
    stage: 0,
    dueAt: new Date().toISOString(),
    answered: 0,
  });
}

export async function prepareFollowup(
  attemptId: number,
  requestId: string,
  schedule: (job: () => Promise<void>) => void,
): Promise<FollowupPreparation> {
  const [previousRequest, snapshot] = await Promise.all([
    readLearningRecord("followup", requestId, followupTask),
    followupSnapshot(attemptId),
  ]);
  if (previousRequest.value) {
    if (previousRequest.value.originAttemptId !== attemptId)
      throw new ApiError(
        409,
        "REQUEST_CHANGED",
        "Bu çalışma başka bir yanıta ait.",
      );
    return { task: previousRequest, preparation: "ready" };
  }
  const { outcome, lease } = snapshot;
  if (outcome.preparation === "ready" || outcome.preparation === "preparing")
    return outcome;

  const original = await getAnswerDetail(attemptId);
  if (!original)
    throw new ApiError(404, "ANSWER_NOT_FOUND", "Bu yanıt bulunamadı.");
  const activity = await checkedR19Activity(
    R19_EDITION_ID,
    original.exercise.code,
    original.material_content_sha256,
  );
  const [{ db }, commit] = await Promise.all([
    getMember(),
    createLearningCommitter(),
  ]);
  const preparing = preparationLease.parse({
    taskKey: lease.value?.taskKey ?? crypto.randomUUID(),
    state: "preparing",
    expiresAt: new Date(Date.now() + leaseMs).toISOString(),
  });
  let revision: number;
  try {
    const [claimed] = await commit([
      {
        kind: "workspace",
        key: lease.key,
        expectedRevision: lease.revision,
        value: preparing,
      },
    ]);
    if (!claimed)
      throw new ApiError(
        503,
        "FOLLOWUP_UNAVAILABLE",
        "Çalışma şu anda başlatılamadı.",
      );
    revision = claimed.revision;
  } catch (error) {
    if (error instanceof ApiError && error.code === "PERSONAL_RECORD_CHANGED")
      return getFollowupPreparation(attemptId);
    throw error;
  }

  const finishLease = (state: "ready" | "retryable"): LearningChange => ({
    kind: "workspace",
    key: lease.key,
    expectedRevision: revision,
    value: { ...preparing, state },
  });
  const release = async () => {
    try {
      await commit([finishLease("retryable")]);
    } catch (error) {
      if (!(
        error instanceof ApiError && error.code === "PERSONAL_RECORD_CHANGED"
      ))
        console.error("r19_followup_release_failed");
    }
  };
  try {
    schedule(async () => {
      try {
        const task = await generateFollowup(
          attemptId,
          original,
          activity,
          db,
          AbortSignal.timeout(88_000),
        );
        // Both the private task and its ready state publish together. An
        // expired owner cannot overwrite a result or put a second task in the queue.
        await commit([
          finishLease("ready"),
          {
            kind: "followup",
            key: preparing.taskKey,
            expectedRevision: 0,
            value: task,
          },
        ]);
      } catch (error) {
        await release();
        if (!(
          error instanceof ApiError && error.code === "PERSONAL_RECORD_CHANGED"
        ))
          console.error("r19_followup_prepare_failed", {
            code: error instanceof ApiError ? error.code : "UNKNOWN",
          });
      }
    });
  } catch {
    await release();
    return retryable;
  }
  return pending;
}

export async function respondFollowup(
  input: {
    key: string;
    response: string;
    stage: number;
    requestId: string;
    practiceOnly: boolean;
  },
  signal?: AbortSignal,
): Promise<FollowupSubmission> {
  const { practiceOnly } = input;
  const response = input.response.trim();
  const identity = [input.key, input.stage, response] as const;
  const signature = learningSignature(
    practiceOnly ? ["early-followup", ...identity] : [...identity],
  );
  // A practice-only note cannot be read as followup_reply evidence, including
  // by an older deployment or the study completion transaction.
  const practiceKey = "followup-practice:" + input.requestId;
  const replyKind = practiceOnly ? "workspace" : "followup_reply";
  const replyKey = practiceOnly ? practiceKey : input.requestId;
  const [before, otherIntent, current] = await Promise.all([
    readLearningRecord(replyKind, replyKey, followupReply),
    readLearningRecord(
      practiceOnly ? "followup_reply" : "workspace",
      practiceOnly ? input.requestId : practiceKey,
      followupReply,
    ),
    readLearningRecord("followup", input.key, followupTask),
  ]);
  const task = current.value;
  if (!task)
    throw new ApiError(404, "TASK_NOT_FOUND", "Bu çalışma bulunamadı.");
  if (
    otherIntent.value ||
    (before.value && before.value.signature !== signature)
  )
    throw new ApiError(
      409,
      "REQUEST_CHANGED",
      "Bu deneme farklı bir yanıtla kaydedilmiş.",
    );
  if (before.value) return { ...before, task: current, practiceOnly };
  if (input.stage !== task.stage || (practiceOnly && task.stage !== 1))
    throw new ApiError(
      409,
      "FOLLOWUP_STAGE_CHANGED",
      "Bu çalışma başka bir aşamaya geçti. Yazdıkların burada; güncel durumu açabilirsin.",
    );
  const due = Date.parse(task.dueAt);
  if (!Number.isFinite(due))
    throw new ApiError(
      503,
      "FOLLOWUP_DATE_UNAVAILABLE",
      "Tekrar tarihi açılamadı. Yazdıkların burada duruyor.",
    );
  if (!practiceOnly && task.stage === 1 && due > Date.now())
    throw new ApiError(
      409,
      "FOLLOWUP_NOT_DUE",
      "Planlı tekrar henüz başlamadı. Erken denemek istersen Yanıtlar’dan açabilirsin.",
    );
  const source = await getR19Topic(task.source.topicCode);
  if (
    !source.nodes.some(
      (n) =>
        n.id === task.source.sourceId &&
        n.source_sha256 === task.source.sourceHash,
    )
  )
    throw new ApiError(409, "MATERIAL_CHANGED", "Kaynak güncellendi.");
  const feedback = await personalLearningTool(
    "r19_targeted_feedback",
    formativeNote,
    {
      passages: task.sourceRefs,
      question: task.questions[input.stage],
      learnerResponse: response,
    },
    "Give formative feedback about this German response. Read learnerResponse literally and discuss that specific wording. Recognize valid alternative formulations. Preserve the learner's intended meaning in correctedDe; if their wording is already grammatical, keep it. If a valid sentence does not answer the requested situation, explain that mismatch kindly and invite a relevant new attempt; do not silently replace the student's meaning with the model answer. Explain the useful distinction in Turkish. correctedDe is ONLY a minimally corrected learnerResponse, never the model answer to question. When the submitted sentence is already grammatical, correctedDe MUST repeat that sentence unchanged, even when it answers a different situation. nextTryTr can invite an answer to the requested situation. Keep the explanation source-grounded. No mastery, score or scheduling decisions." +
      connectorNote,
    signal,
  );
  const at = new Date();
  const reply = followupReply.parse({
    taskKey: input.key,
    stage: input.stage,
    response,
    feedback,
    signature,
    createdAt: at.toISOString(),
  });
  const saveReply: LearningChange = {
    kind: replyKind,
    key: replyKey,
    expectedRevision: before.revision,
    value: reply,
  };
  try {
    if (practiceOnly) {
      const [saved] = await commitLearning([saveReply]);
      return {
        ...saved!,
        value: followupReply.parse(saved?.value),
        task: current,
        practiceOnly,
      };
    }
    const dueAt = new Date(
      at.getTime() + (task.answered ? 3 : 1) * 86400000,
    ).toISOString();
    const [next, saved] = await commitLearning([
      {
        kind: "followup",
        key: input.key,
        expectedRevision: current.revision,
        value: {
          ...task,
          stage: 1,
          dueAt,
          answered: task.answered + 1,
          lastReview: {
            response: reply.response,
            feedback,
            stage: input.stage,
            at: at.toISOString(),
            key: input.requestId,
          },
        },
      },
      saveReply,
    ]);
    return {
      ...saved!,
      value: followupReply.parse(saved?.value),
      task: { ...next!, value: followupTask.parse(next?.value) },
      practiceOnly,
    };
  } catch (error) {
    const replay = await readLearningRecord(replyKind, replyKey, followupReply);
    if (replay.value?.signature === signature)
      return {
        ...replay,
        task: await readLearningRecord("followup", input.key, followupTask),
        practiceOnly,
      };
    throw error;
  }
}
