// One synthetic Live function call. No production integration or side-effecting tool execution.
import { writeFile } from "node:fs/promises";
import { tsImport } from "tsx/esm/api";
const { r19FeedbackSchema } = await tsImport(
  "../../lib/r19/types.ts",
  import.meta.url,
);
process.loadEnvFile(".env.local");
const key = process.env.GEMINI_API_KEY;
if (!key) throw new Error("Saved server key unavailable");
const report = {
  model: "gemini-3.8-live",
  scope:
    "One synthetic function-call feedback payload; no actual app session or learning-state writes",
  setupComplete: false,
  functionCallReceived: false,
  validR19FeedbackSchema: false,
  expectedCorrection: false,
  quotaUnlimitedVerified: false,
  productionProviderChanged: false,
};
const s = { type: "STRING" };
const declaration = {
  name: "r19_formative_feedback",
  description:
    "Return formative German-teaching feedback in Turkish for the supplied synthetic sentence. Never assign scores or mastery.",
  behavior: "BLOCKING",
  parameters: {
    type: "OBJECT",
    properties: {
      summaryTr: s,
      strengthsTr: { type: "ARRAY", items: s },
      suggestionsTr: { type: "ARRAY", items: s },
      correctedText: { type: "STRING", nullable: true },
      errors: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            typeCode: s,
            excerpt: s,
            correctedForm: s,
            explanationTr: s,
            severity: { type: "INTEGER", minimum: 1, maximum: 3 },
          },
          required: [
            "typeCode",
            "excerpt",
            "correctedForm",
            "explanationTr",
            "severity",
          ],
        },
      },
      retryRequired: { type: "BOOLEAN" },
    },
    required: [
      "summaryTr",
      "strengthsTr",
      "suggestionsTr",
      "correctedText",
      "errors",
      "retryRequired",
    ],
  },
};
try {
  const response = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/auth_tokens",
    {
      method: "POST",
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        uses: 1,
        expireTime: new Date(Date.now() + 120000).toISOString(),
        newSessionExpireTime: new Date(Date.now() + 60000).toISOString(),
      }),
      signal: AbortSignal.timeout(20000),
    },
  );
  report.tokenProvisionHttpStatus = response.status;
  const token = await response.json();
  if (response.ok && typeof token.name === "string") {
    await new Promise((resolve) => {
      const url = new URL(
        "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained",
      );
      url.searchParams.set("access_token", token.name);
      const ws = new WebSocket(url);
      let ended = false;
      const finish = () => {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        ws.close();
        resolve();
      };
      const timer = setTimeout(() => {
        report.failure = "BOUNDED_TIMEOUT";
        finish();
      }, 25000);
      ws.onopen = () =>
        ws.send(
          JSON.stringify({
            setup: {
              model: "models/gemini-3.8-live",
              generationConfig: {
                responseModalities: ["AUDIO"],
                maxOutputTokens: 1500,
              },
              systemInstruction: {
                parts: [
                  {
                    text: "For this single synthetic test, return the complete feedback only by calling r19_formative_feedback. Do not speak, do not assign a score or mastery. Explain the supplied rule naturally in Turkish before its corrected example. Source rule: in a neutral German declarative main clause, the finite verb occupies the second constituent position. Input: Heute ich lerne Deutsch. Allowed error type: VERB_POSITION. The exact erroneous excerpt must occur in the input. The expected correction is Heute lerne ich Deutsch.",
                  },
                ],
              },
              tools: [{ functionDeclarations: [declaration] }],
            },
          }),
        );
      ws.onmessage = async (event) => {
        try {
          const message = JSON.parse(
            typeof event.data === "string"
              ? event.data
              : await event.data.text(),
          );
          if (message.setupComplete) {
            report.setupComplete = true;
            ws.send(
              JSON.stringify({
                clientContent: {
                  turns: [
                    {
                      role: "user",
                      parts: [
                        {
                          text: "Please return the Turkish formative feedback for Heute ich lerne Deutsch. using r19_formative_feedback now.",
                        },
                      ],
                    },
                  ],
                  turnComplete: true,
                },
              }),
            );
          }
          for (const call of message.toolCall?.functionCalls ?? []) {
            if (call.name !== "r19_formative_feedback") continue;
            report.functionCallReceived = true;
            const feedback = r19FeedbackSchema.safeParse(call.args);
            report.validR19FeedbackSchema = feedback.success;
            if (feedback.success) {
              report.expectedCorrection =
                feedback.data.correctedText?.trim() ===
                "Heute lerne ich Deutsch.";
              report.exactErrorEvidence = feedback.data.errors.every(
                (e) =>
                  e.typeCode === "VERB_POSITION" &&
                  "Heute ich lerne Deutsch.".includes(e.excerpt) &&
                  e.excerpt.trim().length > 0,
              );
              report.summaryCharacters = feedback.data.summaryTr.length;
            }
            finish();
            return;
          }
          if (message.error) {
            report.failure = "LIVE_SERVER_ERROR";
            finish();
          } else if (message.serverContent?.turnComplete) {
            report.failure = "NO_FUNCTION_CALL";
            finish();
          }
        } catch {
          report.failure = "PROTOCOL_OR_PAYLOAD_FAILURE";
          finish();
        }
      };
      ws.onerror = () => {
        report.failure = "CONNECTION_FAILURE";
        finish();
      };
      ws.onclose = () => finish();
    });
  } else report.failure = "TOKEN_NOT_ISSUED";
} catch {
  report.failure = "NETWORK_OR_SETUP_FAILURE";
}
report.status =
  report.validR19FeedbackSchema &&
  report.expectedCorrection &&
  report.exactErrorEvidence
    ? "PASS"
    : "NOT_VERIFIED";
await writeFile(
  "artifacts/r19/P6/gemini_live_feedback_probe.json",
  JSON.stringify(report, null, 2) + "\n",
);
console.log(JSON.stringify(report));
