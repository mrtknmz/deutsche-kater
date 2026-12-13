import { requirePremium } from "@/lib/billing/access";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { rateLimit } from "@/lib/db/actions";
import {
  apiFailure,
  apiJson,
  ApiError,
  parseBody,
  verifyOrigin,
} from "@/lib/validation/http";
import { patientIdentifierSignals } from "@/lib/validation/privacy";
import { r19NodeId, r19TopicCode, contentHash } from "@/lib/r19/types";
import { R19_EDITION_ID } from "@/lib/r19/source";
import { foldedSearch } from "@/lib/r19/text";
import {
  wordCard,
  wordProfile,
  wordMode,
} from "@/lib/r19/personal-learning-types";
import {
  commitLearning,
  listLearningRecords,
  readLearningRecord,
} from "@/lib/r19/personal-learning-store";
import { prepareWord, reviewWord, saveWord } from "@/lib/r19/word-learning";
export const maxDuration = 120;

const cardKey = z.string().regex(/^w-[a-f0-9]{28}$/u);
const selection = {
  topicCode: r19TopicCode,
  sourceId: r19NodeId,
  phrase: z.string().trim().min(1).max(160),
};
const base = { editionId: z.uuid() };
const input = z.discriminatedUnion("action", [
  z
    .object({
      ...base,
      action: z.literal("prepare"),
      ...selection,
      manual: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      action: z.literal("save"),
      ...selection,
      sourceHash: contentHash,
      profile: wordProfile,
      favorite: z.boolean(),
      expectedRevision: z.number().int().nonnegative(),
    })
    .strict(),
  z
    .object({
      ...base,
      action: z.literal("remove"),
      key: cardKey,
      expectedRevision: z.number().int().nonnegative(),
    })
    .strict(),
  z
    .object({
      ...base,
      action: z.literal("review"),
      key: cardKey,
      mode: wordMode,
      response: z.string().max(12000),
      rating: z.number().int().min(0).max(3),
      requestId: z.uuid(),
    })
    .strict(),
]);
export async function GET(request: Request) {
  try {
    const member = await getMember();
    const q = new URL(request.url).searchParams,
      key = q.get("key");
    if (key)
      return apiJson(
        await readLearningRecord("word", cardKey.parse(key), wordCard, member),
      );
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(9999)
      .parse(q.get("page") ?? 1);
    return apiJson(
      await listLearningRecords(
        "word",
        wordCard,
        {
          page,
          query: foldedSearch((q.get("q") ?? "").slice(0, 100)),
          dueAt: q.get("due") === "1" ? new Date().toISOString() : undefined,
        },
        member,
      ),
    );
  } catch (error) {
    return apiFailure(error);
  }
}
export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const member = await getMember();
    const body = await parseBody(request, input);
    if (body.editionId !== R19_EDITION_ID)
      throw new ApiError(
        409,
        "MATERIAL_CHANGED",
        "Ders güncellendi. Sayfayı yenileyebilirsin.",
      );
    const personalText =
      body.action === "review"
        ? body.response
        : body.action === "prepare"
          ? body.phrase
          : body.action === "save"
            ? [
                body.phrase,
                ...Object.values(body.profile).filter(
                  (v) => typeof v === "string",
                ),
              ].join(" ")
            : "";
    if (patientIdentifierSignals(personalText).length)
      throw new ApiError(
        400,
        "PATIENT_IDENTIFIER",
        "Kişisel hasta bilgisi yerine anonim bir örnek kullanabilirsin.",
      );
    const needsAI =
      (body.action === "prepare" && !body.manual) ||
      (body.action === "review" && body.mode === "usage");
    if (needsAI) await requirePremium(member);
    await rateLimit(needsAI ? "tutor" : "submit", member.db);
    if (body.action === "prepare")
      return apiJson(
        await prepareWord(
          body.topicCode,
          body.sourceId,
          body.phrase,
          request.signal,
          member,
          body.manual,
        ),
      );
    if (body.action === "save") return apiJson(await saveWord(body, member));
    if (body.action === "review") {
      if (body.mode !== "recognition" && body.response.trim().length < 2)
        throw new ApiError(400, "EMPTY_RESPONSE", "Yanıtını yazabilirsin.");
      return apiJson(await reviewWord(body, request.signal, member));
    }
    const current = await readLearningRecord(
      "word",
      body.key,
      wordCard,
      member,
    );
    if (current.revision !== body.expectedRevision)
      throw new ApiError(
        409,
        "PERSONAL_RECORD_CHANGED",
        "Kelime güncellendi. Güncel kaydı açabilirsin.",
      );
    return apiJson(
      (
        await commitLearning(
          [
            {
              kind: "word",
              key: body.key,
              expectedRevision: current.revision,
              value: null,
            },
          ],
          member,
        )
      )[0],
    );
  } catch (error) {
    return apiFailure(error);
  }
}
