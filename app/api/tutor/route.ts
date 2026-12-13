import { requirePremium } from "@/lib/billing/access";
import { reserveQuestion } from "@/lib/billing/trial";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { createAdminClient } from "@/lib/supabase/admin";
import { tutorSchema } from "@/lib/validation/inputs";
import { patientIdentifierSignals } from "@/lib/validation/privacy";
import {
  apiFailure,
  ApiError,
  parseBody,
  verifyOrigin,
} from "@/lib/validation/http";
import { rateLimit } from "@/lib/db/actions";

import {
  GEMINI_LIVE,
  GEMINI_PROVIDER,
  GeminiLiveError,
  hasLiveInternalMarkers,
  requestGeminiLiveTool,
} from "@/lib/ai/gemini-live";
import { r19TutorContext, R19_TUTOR_SYSTEM } from "@/lib/ai/r19-context";
import { hasTutorDirectiveProse } from "@/lib/ai/r19-tutor-turns";
import {
  R19_EDITION_ID,
  getR19Catalog,
  materialResult,
} from "@/lib/r19/source";
import { r19TopicCode, r19NodeId } from "@/lib/r19/types";

export const maxDuration = 180;
export const runtime = "nodejs";
const tutorAnswer = z
  .object({
    answer: z.string().trim().min(1).max(16000),
    sourceNodeIds: z.array(r19NodeId).max(4),
  })
  .strict();
const metadata = z
  .object({
    edition_id: z.string(),
    source_refs: z.array(
      z.object({ topic_code: r19TopicCode, node_id: r19NodeId }),
    ),
  })
  .passthrough();
export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const member = await getMember();
    const { userId } = member;
    const input = await parseBody(request, tutorSchema);
    if (input.mode !== "chat")
      throw new ApiError(
        410,
        "MODE_RETIRED",
        "Bu çalışma modu artık kullanılmıyor.",
      );
    if (input.editionId !== R19_EDITION_ID)
      throw new ApiError(
        409,
        "MATERIAL_CHANGED",
        "Ders içeriği güncellendi. Sayfayı yenileyip devam edebilirsin.",
      );
    await rateLimit("tutor");
    if (patientIdentifierSignals(input.message).length)
      throw new ApiError(
        400,
        "PATIENT_IDENTIFIER",
        "Kişisel hasta bilgisi yerine anonim bir örnek kullanabilirsin.",
      );
    await requirePremium(member, () => reserveQuestion(userId, input));
    const prepared = await r19TutorContext({
      message: input.message,
      topicCode: input.topicCode,
      threadId: input.threadId,
      requestId: input.requestId,
    });
    const catalog = await getR19Catalog();
    const admin = createAdminClient();
    const threadId = materialResult(
      await admin.rpc("r19_begin_tutor_turn", {
        p_user_id: userId,
        p_edition_id: input.editionId,
        p_thread_id: prepared.tail.thread?.id ?? null,
        p_request_id: input.requestId,
        p_message: input.message,
        p_topic_code: input.topicCode ?? null,
        p_source_refs: prepared.sourceRefs,
      }),
      z.uuid(),
    );
    const cached = materialResult(
      await admin
        .from("tutor_messages")
        .select("message_text,message_json")
        .eq("user_id", userId)
        .eq("material_edition_id", input.editionId)
        .eq("request_id", input.requestId)
        .eq("role", "assistant")
        .maybeSingle(),
      z.object({ message_text: z.string(), message_json: metadata }).nullable(),
    );
    const links = (refs: z.infer<typeof metadata>["source_refs"]) => {
      const seen = new Set<string>();
      return refs.flatMap((ref) => {
        if (seen.has(ref.topic_code)) return [];
        seen.add(ref.topic_code);
        const topic = catalog.topics.find((t) => t.code === ref.topic_code);
        return topic
          ? [
              {
                title: topic.title,
                href: `/learn/${topic.code}#${ref.node_id}`,
              },
            ]
          : [];
      });
    };
    const encoder = new TextEncoder();
    const turnAbort = new AbortController();
    const signal = AbortSignal.any([request.signal, turnAbort.signal]);
    let cancelled = false;
    const body = new ReadableStream({
      async start(controller) {
        const emit = (event: unknown) => {
          if (!cancelled)
            controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        };
        emit({ type: "thread", threadId });
        try {
          if (cached) {
            if (hasLiveInternalMarkers(cached.message_text))
              throw new GeminiLiveError("LIVE_RESULT_INVALID");
            emit({
              type: "sources",
              sources: links(cached.message_json.source_refs),
            });
            emit({ type: "text", text: cached.message_text });
            emit({ type: "done" });
            if (!cancelled) controller.close();
            return;
          }
          const available = new Map(
            prepared.sourceRefs.map((ref) => [ref.node_id, ref]),
          );
          const history = prepared.tail.messages
            .filter((message) => !hasLiveInternalMarkers(message.message_text))
            .map((message) => ({
              role: message.role,
              text: message.message_text?.slice(0, 1800),
            }));
          const generate = (attempt: number) =>
            requestGeminiLiveTool({
              system:
                R19_TUTOR_SYSTEM +
                "\nUse r19_tutor_answer as the sole output channel, including brief answers. Write only polished learner-facing prose, with standard Turkish spelling. State the scope of a rule; preserve distinctions such as a neutral default versus an exception. sourceNodeIds lists up to four provided nodes that directly support the response. For a greeting, an unclear fragment or a turn with no directly relevant passages, use an empty list. Do not speak, cite unrelated passages or answer an earlier question instead. " +
                JSON.stringify({
                  context: prepared.context,
                  completedConversation: attempt ? history.slice(-2) : history,
                  ...(attempt
                    ? {
                        correction:
                          "The previous attempt could not be accepted. Return one complete Turkish answer through the tool. Explain corrections as facts (for example, doğrusu jede Nacht), never as commands such as demelisin, söylemelisin or yazınız. Quoted translations can retain a command when that is their actual meaning. Use only exact IDs from allowedSourceNodeIds for directly relevant passages. Do not invent an identifier or expose reasoning. Keep all necessary qualifications and examples within the answer field.",
                        allowedSourceNodeIds: [...available.keys()],
                      }
                    : {}),
                }) +
                "\nAnswer every part of the CURRENT question through r19_tutor_answer. The answer field must contain the entire explanation, including the requested linguistic reason and relevant qualifications; a yes/no confirmation alone does not answer a request to explain why. Do not leave any teaching content only in speech. Call the tool once with the complete written answer and do not speak before or after it.",
              realtimeText: attempt === 0,
              turns: [
                {
                  role: "user",
                  text:
                    "Şu andaki soru aşağıdaki alıntıdır. Yanıtını ses yerine r19_tutor_answer aracına yaz.\n" +
                    JSON.stringify({ question: input.message }),
                },
              ],
              tool: {
                name: "r19_tutor_answer",
                description:
                  "Return the complete Turkish answer and the directly supporting book node IDs, if any.",
                schema: tutorAnswer,
                terminal: true,
              },
              accept: ({ answer, sourceNodeIds }) =>
                !/<\/?think\b/i.test(answer) &&
                !hasTutorDirectiveProse(answer) &&
                new Set(sourceNodeIds).size === sourceNodeIds.length &&
                sourceNodeIds.every((id) => available.has(id)),
              maxOutputTokens: [4500, 3500, 2500][attempt] ?? 2500,
              timeoutMs: [35_000, 22_000, 16_000][attempt] ?? 16_000,
              signal,
            });
          let generated: z.infer<typeof tutorAnswer> | undefined;
          for (let attempt = 0; attempt < 3; attempt++) {
            if (attempt)
              emit({ type: "status", text: "Yanıt yeniden hazırlanıyor…" });
            try {
              generated = await generate(attempt);
              break;
            } catch (error) {
              if (
                signal.aborted ||
                attempt === 2 ||
                !(error instanceof GeminiLiveError) ||
                ![
                  "LIVE_TOOL_MISSING",
                  "LIVE_RESULT_INVALID",
                  "LIVE_TIMEOUT",
                  "LIVE_CONNECTION_FAILED",
                  "LIVE_INTERRUPTED",
                  "LIVE_PROTOCOL",
                ].includes(error.code)
              )
                throw error;
            }
          }
          if (!generated) throw new GeminiLiveError("LIVE_RESULT_INVALID");
          const { answer, sourceNodeIds } = generated;
          const answerRefs = sourceNodeIds.map((id) => available.get(id)!);
          signal.throwIfAborted();
          const stored = materialResult(
            await admin.rpc("r19_finish_tutor_turn", {
              p_user_id: userId,
              p_edition_id: input.editionId,
              p_thread_id: threadId,
              p_request_id: input.requestId,
              p_message: answer.replace(/\\(["“”„])/g, "$1"),
              p_source_refs: answerRefs,
              p_provider: GEMINI_PROVIDER,
              p_model: GEMINI_LIVE,
            }),
            z.object({ text: z.string(), message_json: metadata }),
          );
          emit({
            type: "sources",
            sources: links(stored.message_json.source_refs),
          });
          emit({ type: "text", text: stored.text });
          emit({ type: "done" });
        } catch (error) {
          if (!signal.aborted)
            console.error("tutor_response_failed", {
              code:
                error instanceof GeminiLiveError
                  ? error.code
                  : "TUTOR_REQUEST_FAILED",
            });
          emit({
            type: "error",
            error: "Yanıt yarıda kaldı. Aynı soruyu yeniden gönderebilirsin.",
          });
        }
        if (!cancelled) controller.close();
      },
      cancel() {
        cancelled = true;
        turnAbort.abort();
      },
    });
    return new Response(body, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "private, no-store",
        Vary: "Cookie",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return apiFailure(error);
  }
}
