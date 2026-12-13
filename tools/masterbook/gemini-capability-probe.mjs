// Bounded, synthetic API checks. Run with Node24 --env-file=.env.local.
// No credentials, ephemeral tokens or provider error bodies are written.
import { readFile, writeFile } from "node:fs/promises";

const output = "artifacts/r19/P5/gemini_access_probe.json";
const report = JSON.parse(await readFile(output, "utf8"));
const key = process.env.GEMINI_API_KEY;
if (!key)
  throw new Error(
    "GEMINI_API_KEY is required in the private local environment",
  );
const headers = { "x-goog-api-key": key, "Content-Type": "application/json" };
async function post(path, body) {
  const response = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/" + path,
    {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    },
  );
  const json = await response.json();
  return { response, json };
}
function failure(error) {
  return error?.name === "TimeoutError"
    ? "TIMEOUT"
    : "NETWORK_OR_PARSE_FAILURE";
}
async function save() {
  report.probeUpdatedAt = new Date().toISOString();
  await writeFile(output, JSON.stringify(report, null, 2) + "\n");
}

try {
  const { response, json } = await post(
    "models/gemini-3.8-flash:generateContent",
    {
      contents: [
        {
          parts: [
            {
              text: "Translate Guten Morgen into Turkish. Return only the requested JSON object.",
            },
          ],
        },
      ],
      generationConfig: {
        maxOutputTokens: 256,
        responseMimeType: "application/json",
        responseJsonSchema: {
          type: "object",
          properties: { translation: { type: "string" } },
          required: ["translation"],
          additionalProperties: false,
        },
      },
    },
  );
  const text =
    json.candidates?.[0]?.content?.parts
      ?.filter((p) => !p.thought)
      .map((p) => p.text ?? "")
      .join("") ?? "";
  let valid = false;
  try {
    const value = JSON.parse(text);
    valid =
      typeof value.translation === "string" && Object.keys(value).length === 1;
  } catch {
    /* failed structured response */
  }
  report.structuredTextProbe = {
    model: "gemini-3.8-flash",
    httpStatus: response.status,
    validJsonSchema: valid,
    ...(response.ok ? {} : { errorStatus: json.error?.status ?? "UNKNOWN" }),
  };
} catch (error) {
  report.structuredTextProbe = { error: failure(error) };
}
await save();
console.log(
  "Structured text probe:",
  JSON.stringify(report.structuredTextProbe),
);

report.ttsProbes = [];
for (const [locale, text] of [
  ["de-DE", "Guten Morgen."],
  ["tr-TR", "Günaydın."],
]) {
  try {
    const { response, json } = await post(
      "models/gemini-3.8-flash-tts:generateContent",
      {
        contents: [
          {
            parts: [
              {
                text: `Read exactly this text in ${locale}, without adding any words: ${text}`,
              },
            ],
          },
        ],
        generationConfig: {
          responseModalities: ["AUDIO"],
          maxOutputTokens: 1024,
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } },
          },
        },
      },
    );
    const audio =
      json.candidates?.[0]?.content?.parts?.filter((p) =>
        p.inlineData?.mimeType?.startsWith("audio/"),
      ) ?? [];
    report.ttsProbes.push({
      model: "gemini-3.8-flash-tts",
      locale,
      httpStatus: response.status,
      audioBytes: audio.reduce(
        (n, p) => n + Buffer.from(p.inlineData.data, "base64").length,
        0,
      ),
      exactRecitationAudited: false,
      ...(response.ok ? {} : { errorStatus: json.error?.status ?? "UNKNOWN" }),
    });
  } catch (error) {
    report.ttsProbes.push({ locale, error: failure(error) });
  }
  await save();
  console.log("TTS probe:", JSON.stringify(report.ttsProbes.at(-1)));
}

try {
  const { response, json } = await post("auth_tokens", {
    uses: 1,
    expireTime: new Date(Date.now() + 120000).toISOString(),
    newSessionExpireTime: new Date(Date.now() + 60000).toISOString(),
  });
  report.liveProbe = {
    model: "gemini-3.8-live",
    tokenProvisionHttpStatus: response.status,
    setupComplete: false,
    audioBytes: 0,
    transcriptCharacters: 0,
    turnComplete: false,
  };
  if (!response.ok || typeof json.name !== "string") {
    report.liveProbe.errorStatus = json.error?.status ?? "TOKEN_NOT_ISSUED";
  } else {
    await new Promise((resolve) => {
      const url = new URL(
        "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained",
      );
      url.searchParams.set("access_token", json.name);
      const ws = new WebSocket(url);
      let closed = false;
      const finish = () => {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        ws.close();
        resolve();
      };
      const timer = setTimeout(() => {
        report.liveProbe.timeout = true;
        finish();
      }, 25000);
      ws.onopen = () =>
        ws.send(
          JSON.stringify({
            setup: {
              model: "models/gemini-3.8-live",
              generationConfig: {
                responseModalities: ["AUDIO"],
                maxOutputTokens: 256,
              },
              outputAudioTranscription: {},
              systemInstruction: {
                parts: [
                  {
                    text: "For this connection test, respond only with Guten Morgen and no other words.",
                  },
                ],
              },
            },
          }),
        );
      ws.onmessage = async (event) => {
        try {
          const raw =
            typeof event.data === "string"
              ? event.data
              : await event.data.text();
          const message = JSON.parse(raw);
          if (message.setupComplete) {
            report.liveProbe.setupComplete = true;
            ws.send(
              JSON.stringify({
                clientContent: {
                  turns: [{ role: "user", parts: [{ text: "Greet me." }] }],
                  turnComplete: true,
                },
              }),
            );
          }
          const content = message.serverContent;
          for (const part of content?.modelTurn?.parts ?? []) {
            if (part.inlineData?.mimeType?.startsWith("audio/"))
              report.liveProbe.audioBytes += Buffer.from(
                part.inlineData.data,
                "base64",
              ).length;
            if (part.text && !part.thought)
              report.liveProbe.transcriptCharacters += part.text.length;
          }
          report.liveProbe.transcriptCharacters +=
            content?.outputTranscription?.text?.length ?? 0;
          if (content?.turnComplete) {
            report.liveProbe.turnComplete = true;
            finish();
          }
          if (message.error) {
            report.liveProbe.errorStatus = "LIVE_SERVER_ERROR";
            finish();
          }
        } catch {
          report.liveProbe.errorStatus = "LIVE_PROTOCOL_FAILURE";
          finish();
        }
      };
      ws.onerror = () => {
        report.liveProbe.errorStatus = "WEBSOCKET_CONNECTION_FAILURE";
        finish();
      };
      ws.onclose = (event) => {
        report.liveProbe.closeCode = event.code;
        finish();
      };
    });
  }
} catch (error) {
  report.liveProbe = { error: failure(error) };
}
report.quotaUnlimitedVerified = false;
report.productionProviderChanged = false;
await save();
console.log("Live probe:", JSON.stringify(report.liveProbe));
