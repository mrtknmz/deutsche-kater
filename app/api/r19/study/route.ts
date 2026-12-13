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
import { R19_EDITION_ID } from "@/lib/r19/source";
import { studySession } from "@/lib/r19/personal-learning-types";
import { studyScope, studyMode } from "@/lib/r19/study-selection";
import { readLearningRecord } from "@/lib/r19/personal-learning-store";
import {
  activeStudySession,
  completeStudyItem,
  startStudySession,
  studyItemData,
} from "@/lib/r19/study-session";
const input = z.discriminatedUnion("action", [
  z
    .object({
      editionId: z.uuid(),
      action: z.literal("start"),
      requestId: z.uuid(),
      count: z.number().int().min(1).max(20),
      mode: studyMode,
      scope: studyScope.default({ kind: "all" }),
      replace: z.boolean().default(false),
    })
    .strict(),
  z
    .object({
      editionId: z.uuid(),
      action: z.literal("complete"),
      sessionKey: z.uuid(),
      itemId: z.string().max(100),
      evidenceKey: z.string().max(240),
      skipped: z.boolean().default(false),
    })
    .strict(),
]);
export async function GET(request: Request) {
  try {
    await getMember();
    const key = new URL(request.url).searchParams.get("key");
    const session = key
      ? await readLearningRecord("session", z.uuid().parse(key), studySession)
      : await activeStudySession();
    return apiJson({
      session,
      current: session?.value ? await studyItemData(session) : null,
    });
  } catch (error) {
    return apiFailure(error);
  }
}
export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    await getMember();
    const body = await parseBody(request, input);
    if (body.editionId !== R19_EDITION_ID)
      throw new ApiError(
        409,
        "MATERIAL_CHANGED",
        "Kaynak güncellendi. Sayfayı yenileyebilirsin.",
      );
    await rateLimit("submit");
    const raw =
      body.action === "start"
        ? await startStudySession(body)
        : await completeStudyItem(body);
    const session = {
      ...raw,
      value: raw.value === null ? null : studySession.parse(raw.value),
    };
    return apiJson({
      session,
      current: session.value ? await studyItemData(session) : null,
    });
  } catch (error) {
    return apiFailure(error);
  }
}
