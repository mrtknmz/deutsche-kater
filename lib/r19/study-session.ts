import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { getDue, getErrors, getToday } from "@/lib/db/queries";
import { ApiError } from "@/lib/validation/http";
import {
  getR19Catalog,
  getR19Practice,
  materialResult,
  R19_EDITION_ID,
} from "./source";
import {
  commitLearning,
  listLearningRecords,
  readLearningRecord,
} from "./personal-learning-store";
import {
  followupReply,
  followupTask,
  studySession,
  wordCard,
  wordReview,
  type PersonalRecord,
  type StudyItem,
  type StudySession,
  type WordMode,
} from "./personal-learning-types";
import { checkedR19Activity } from "./practice";
import {
  resolveStudyScope,
  studyScopeKey,
  type StudyScope,
} from "./study-selection";

export async function activeStudySession() {
  return (
    (
      await listLearningRecords("session", studySession, {
        limit: 1,
        status: "active",
      })
    ).entries.find((r) => r.value?.status === "active") ?? null
  );
}
export async function startStudySession(input: {
  requestId: string;
  count: number;
  mode: "mixed" | "reviews" | "words" | "mistakes";
  replace: boolean;
  scope?: StudyScope;
}) {
  const scope = input.scope ?? { kind: "all" };
  const replay = await readLearningRecord(
    "session",
    input.requestId,
    studySession,
  );
  if (replay.value) {
    if (
      studyScopeKey(replay.value.scope) !== studyScopeKey(scope) ||
      (replay.value.mode && replay.value.mode !== input.mode) ||
      (replay.value.requestedCount &&
        replay.value.requestedCount !== input.count)
    )
      throw new ApiError(
        409,
        "REQUEST_CHANGED",
        "Bu istek başka bir çalışma seçimiyle kullanılmış. Yeni bir çalışma başlatabilirsin.",
      );
    return replay;
  }
  const catalog = await getR19Catalog();
  let selected;
  try {
    selected = resolveStudyScope(scope, catalog);
  } catch {
    throw new ApiError(
      400,
      "STUDY_SCOPE_NOT_FOUND",
      "Bu bölüm veya konu bulunamadı. Yeni bir seçim yapabilirsin.",
    );
  }
  const active = await activeStudySession();
  if (active && !input.replace) return active;
  const [due, errors, today, words, followups] = await Promise.all([
    getDue(),
    getErrors(),
    input.mode === "mixed" ? getToday() : null,
    listLearningRecords("word", wordCard, {
      limit: 100,
      ...(input.mode === "words"
        ? { orderByDue: true }
        : { dueAt: new Date().toISOString() }),
      ...(scope.kind === "all" ? {} : { topicCodes: selected.topicCodes }),
    }),
    listLearningRecords("followup", followupTask, {
      limit: 100,
      dueAt: new Date().toISOString(),
      ...(scope.kind === "all" ? {} : { objectiveCodes: selected.goalCodes }),
    }),
  ]);
  const goals = catalog.topics.flatMap((topic) =>
    topic.objectives.map((goal) => ({ topic, goal })),
  );
  // A shared goal may reinforce several lessons. Resolve its display/queue
  // association within the learner's selection; retain the original passages.
  const scopedGoals = goals.filter((g) =>
    selected.topicCodes.includes(g.topic.code),
  );
  const codeForId = (id: string) =>
    goals.find((g) => g.goal.id === id)?.goal.code;
  const errorCodes = errors.map((e) => codeForId(e.objective_id));
  const dayCodes = (today?.daily_study_plan_items ?? []).map((i) =>
    i.objective_id ? codeForId(i.objective_id) : undefined,
  );
  const dueCodes = due.map((d) => d.topic_code);
  const eligibleCodes =
    input.mode === "mistakes"
      ? errorCodes
      : input.mode === "reviews"
        ? dueCodes
        : [
            ...dueCodes,
            ...errorCodes,
            ...dayCodes,
            ...goals.map((g) => g.goal.code),
          ];
  const codes = [
    ...new Set(
      eligibleCodes.filter(
        (x): x is string => !!x && selected.goalCodes.includes(x),
      ),
    ),
  ];
  const material: StudyItem[] = [];
  if (input.mode !== "words")
    for (
      let offset = 0;
      offset < codes.length && material.length < input.count;
      offset += 4
    ) {
      const practices = await Promise.all(
        codes.slice(offset, offset + 4).map(getR19Practice),
      );
      for (const practice of practices) {
        if (practice.eligibility.unlock_state === "LOCKED") continue;
        const topic = scopedGoals.find(
          (g) => g.goal.code === practice.objective.code,
        )?.topic;
        if (!topic) continue;
        for (const exercise of practice.exercises.slice(0, 2))
          material.push({
            id: randomUUID(),
            kind: "exercise",
            topicCode: topic.code,
            title: practice.objective.title,
            objectiveCode: practice.objective.code,
            exerciseCode: exercise.code,
            contentHash: exercise.content_sha256,
          });
      }
    }
  const wordItems: StudyItem[] = words.entries.flatMap((r) => {
    if (!r.value || !selected.topicCodes.includes(r.value.source.topicCode))
      return [];
    const card = r.value;
    const mode = (
      Object.entries(card.states) as [
        WordMode,
        typeof card.states.recognition,
      ][]
    ).sort((a, b) => a[1].dueAt.localeCompare(b[1].dueAt))[0]![0];
    return [
      {
        id: randomUUID(),
        kind: "word",
        targetKey: r.key,
        topicCode: card.source.topicCode,
        title: card.profile.meaningTr,
        mode,
      },
    ];
  });
  const followupItems: StudyItem[] = followups.entries.flatMap((r) => {
    const topic = r.value
      ? scopedGoals.find((g) => g.goal.code === r.value!.objectiveCode)?.topic
      : undefined;
    return r.value && topic && selected.topicCodes.includes(topic.code)
      ? [
          {
            id: randomUUID(),
            kind: "followup",
            targetKey: r.key,
            stage: r.value.stage,
            topicCode: topic.code,
            title: "Önceki yanıtından yeni bir deneme",
          },
        ]
      : [];
  });
  const pools =
    input.mode === "words"
      ? [wordItems]
      : input.mode === "mistakes"
        ? [followupItems, material]
        : [wordItems, followupItems, material];
  const items: StudyItem[] = [];
  while (items.length < input.count && pools.some((pool) => pool.length))
    for (const pool of pools) {
      if (items.length >= input.count) break;
      const item = pool.shift();
      if (item) items.push(item);
    }
  if (!items.length)
    throw new ApiError(
      400,
      "NO_STUDY_ITEMS",
      input.mode === "words"
        ? "Henüz tekrar edilecek kelime yok. Dersten bir ifade ekleyebilirsin."
        : "Bu seçimde bekleyen çalışma yok. Farklı bir konu veya çalışma biçimi seçebilirsin.",
    );
  const value = studySession.parse({
    title: `${items.length} soruluk çalışma`,
    scope,
    mode: input.mode,
    requestedCount: input.count,
    status: "active",
    items,
    completed: [],
    createdAt: new Date().toISOString(),
    finishedAt: null,
  });
  const changes =
    active?.value && input.replace
      ? [
          {
            kind: "session" as const,
            key: active.key,
            expectedRevision: active.revision,
            value: {
              ...active.value,
              status: "abandoned",
              finishedAt: new Date().toISOString(),
            },
          },
        ]
      : [];
  try {
    return (
      await commitLearning([
        ...changes,
        {
          kind: "session",
          key: input.requestId,
          expectedRevision: replay.revision,
          value,
        },
      ])
    ).at(-1)!;
  } catch (error) {
    const next = await activeStudySession();
    if (next) return next;
    throw error;
  }
}
export async function studyItemData(session: PersonalRecord<StudySession>) {
  const item = session.value?.items.find(
    (i) => !session.value?.completed.some((c) => c.itemId === i.id),
  );
  if (!item || session.value?.status !== "active") return null;
  if (item.kind === "exercise") {
    const activity = await checkedR19Activity(
      R19_EDITION_ID,
      item.exerciseCode,
      item.contentHash,
    );
    return {
      item,
      practice: { ...activity.practice, exercises: [activity.item] },
    };
  }
  if (item.kind === "word")
    return {
      item,
      word: await readLearningRecord("word", item.targetKey, wordCard),
    };
  return {
    item,
    task: await readLearningRecord("followup", item.targetKey, followupTask),
  };
}
export async function completeStudyItem(input: {
  sessionKey: string;
  itemId: string;
  evidenceKey: string;
  skipped: boolean;
}) {
  const current = await readLearningRecord(
      "session",
      input.sessionKey,
      studySession,
    ),
    run = current.value;
  if (!run)
    throw new ApiError(404, "SESSION_NOT_FOUND", "Bu çalışma bulunamadı.");
  const item = run.items.find((i) => i.id === input.itemId);
  if (!item)
    throw new ApiError(
      400,
      "ITEM_NOT_FOUND",
      "Bu soru çalışmanın bir parçası değil.",
    );
  const previous = run.completed.find((c) => c.itemId === item.id);
  if (previous) {
    if (
      previous.evidenceKey !== input.evidenceKey ||
      !!previous.skipped !== input.skipped
    )
      throw new ApiError(
        409,
        "PERSONAL_RECORD_CHANGED",
        "Bu soru başka bir yerde tamamlanmış. Çalışmayı yenileyebilirsin.",
      );
    return current;
  }
  if (run.status !== "active")
    throw new ApiError(
      409,
      "SESSION_CLOSED",
      "Bu çalışma tamamlanmış. Yeni bir çalışma başlatabilirsin.",
    );
  if (!input.skipped) {
    if (item.kind === "exercise") {
      const { db, userId } = await getMember();
      const found = materialResult(
        await db
          .from("exercise_attempts")
          .select("id,material_content_sha256,exercise:exercises!inner(code)")
          .eq("id", Number(input.evidenceKey))
          .eq("user_id", userId)
          .eq("material_edition_id", R19_EDITION_ID)
          .gte("submitted_at", run.createdAt)
          .maybeSingle(),
        z
          .object({
            id: z.number(),
            material_content_sha256: z.string(),
            exercise: z.object({ code: z.string() }),
          })
          .nullable(),
      );
      if (
        !found ||
        found.exercise.code !== item.exerciseCode ||
        found.material_content_sha256 !== item.contentHash
      )
        throw new ApiError(
          400,
          "INVALID_EVIDENCE",
          "Bu yanıt bu soruya ait değil.",
        );
    } else if (item.kind === "word") {
      const review = await readLearningRecord(
        "word_review",
        input.evidenceKey,
        wordReview,
      );
      if (
        !review.value ||
        review.value.cardKey !== item.targetKey ||
        review.value.mode !== item.mode ||
        review.value.createdAt < run.createdAt
      )
        throw new ApiError(
          400,
          "INVALID_EVIDENCE",
          "Bu kelime çalışmasının kaydı bulunamadı.",
        );
    } else {
      const reply = await readLearningRecord(
        "followup_reply",
        input.evidenceKey,
        followupReply,
      );
      if (
        !reply.value ||
        reply.value.taskKey !== item.targetKey ||
        reply.value.stage !== item.stage ||
        reply.value.createdAt < run.createdAt
      )
        throw new ApiError(
          400,
          "INVALID_EVIDENCE",
          "Bu yeni denemenin kaydı bulunamadı.",
        );
    }
  }
  const completed = [
    ...run.completed,
    {
      itemId: item.id,
      evidenceKey: input.evidenceKey,
      skipped: input.skipped,
      completedAt: new Date().toISOString(),
    },
  ];
  const finished = completed.length === run.items.length;
  return (
    await commitLearning([
      {
        kind: "session",
        key: current.key,
        expectedRevision: current.revision,
        value: {
          ...run,
          completed,
          status: finished ? "completed" : "active",
          finishedAt: finished ? new Date().toISOString() : null,
        },
      },
    ])
  )[0]!;
}
