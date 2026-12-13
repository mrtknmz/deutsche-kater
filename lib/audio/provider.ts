import "server-only";

import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { EdgeTTS } from "node-edge-tts";

/**
 * Audio is intentionally a server-only capability. The browser receives a
 * short-lived signed URL, never the provider key, SSML, transcript or raw
 * provider response.
 */
export type AudioLocale = "de-DE" | "tr-TR";
export type AudioMimeType = "audio/mpeg" | "audio/wav";
export const AZURE_OUTPUT_FORMAT = "audio-24khz-96kbitrate-mono-mp3" as const;
export const EDGE_TTS_OUTPUT_FORMAT =
  "audio-24khz-96kbitrate-mono-mp3" as const;
export const PIPER_OUTPUT_FORMAT = "audio/wav" as const;
export const AUDIO_BUCKET = "audio-private";
export const AUDIO_SIGNED_URL_SECONDS = 600;

const DEFAULT_VOICES: Record<AudioLocale, string> = {
  "de-DE": "de-DE-KatjaNeural",
  "tr-TR": "tr-TR-EmelNeural",
};

const DEFAULT_PIPER_VOICES: Record<AudioLocale, string> = {
  "de-DE": "de_DE-thorsten-medium",
  "tr-TR": "tr_TR-dfki-medium",
};

const DEFAULT_EDGE_TTS_VOICES: Record<AudioLocale, string> = {
  "de-DE": "de-DE-AmalaNeural",
  "tr-TR": "tr-TR-EmelNeural",
};
const DEFAULT_EDGE_TTS_RATE = "-6%";
const DEFAULT_EDGE_TTS_PITCH = "-3Hz";
const DEFAULT_EDGE_TTS_VOLUME = "+0%";

export type AudioAsset = {
  id: string;
  storagePath: string;
  mimeType: AudioMimeType;
  byteLength: number;
  locale: AudioLocale;
  voice: string;
  provider: AudioProviderName;
  contentHash: string;
};

export type SynthesizedAudio = AudioAsset & { bytes: Uint8Array };

export type AudioSynthesisOptions = {
  locale?: AudioLocale;
  voice?: string;
  storagePath?: string;
};

export interface AudioProvider {
  synthesize(
    text: string,
    assetId: string,
    options?: AudioSynthesisOptions,
  ): Promise<SynthesizedAudio>;
  transcribe(asset: AudioAsset): Promise<string>;
}

export class AudioProviderError extends Error {
  constructor(message = "Audio provider unavailable") {
    super(message);
    this.name = "AudioProviderError";
  }
}

function enabled(name: string) {
  return process.env[name]?.trim().toLowerCase() === "true";
}

function validVoice(value: string | undefined, fallback: string) {
  return value && /^[A-Za-z0-9_-]{3,80}$/.test(value) ? value : fallback;
}

function configuredEndpoint() {
  const custom = process.env.AZURE_SPEECH_ENDPOINT?.trim();
  const region = process.env.AZURE_SPEECH_REGION?.trim();
  if (custom) {
    try {
      const url = new URL(custom);
      if (url.protocol !== "https:") return null;
      const pathname = url.pathname.replace(/\/+$/, "");
      return `${url.origin}${pathname.endsWith("/cognitiveservices/v1") ? pathname : `${pathname}/cognitiveservices/v1`}`;
    } catch {
      return null;
    }
  }
  return region && /^[a-z0-9-]{2,32}$/i.test(region)
    ? `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`
    : null;
}

export type AudioProviderConfig = {
  provider: "azure-speech";
  key: string;
  endpoint: string;
  outputFormat: typeof AZURE_OUTPUT_FORMAT;
  voices: Record<AudioLocale, string>;
};

export type PiperAudioProviderConfig = {
  provider: "piper-local";
  mode: "stored" | "local";
  binary: string | null;
  models: Record<AudioLocale, string | null>;
  outputFormat: typeof PIPER_OUTPUT_FORMAT;
  voices: Record<AudioLocale, string>;
};

export type EdgeTtsAudioProviderConfig = {
  provider: "edge-tts";
  outputFormat: typeof EDGE_TTS_OUTPUT_FORMAT;
  voices: Record<AudioLocale, string>;
  rate: string;
  pitch: string;
  volume: string;
  timeoutMs: number;
};

export type AudioProviderName = "azure-speech" | "piper-local" | "edge-tts";
export type AudioRuntimeConfig =
  AudioProviderConfig | PiperAudioProviderConfig | EdgeTtsAudioProviderConfig;
export type AudioUse = "pronunciation" | "listening";

export function getAudioProviderConfig(): AudioProviderConfig | null {
  const key = process.env.AZURE_SPEECH_KEY?.trim();
  const endpoint = configuredEndpoint();
  if (!key || !endpoint) return null;
  return {
    provider: "azure-speech" as const,
    key,
    endpoint,
    outputFormat: AZURE_OUTPUT_FORMAT,
    voices: {
      "de-DE": validVoice(
        process.env.AZURE_SPEECH_VOICE_DE,
        DEFAULT_VOICES["de-DE"],
      ),
      "tr-TR": validVoice(
        process.env.AZURE_SPEECH_VOICE_TR,
        DEFAULT_VOICES["tr-TR"],
      ),
    },
  };
}

/**
 * Piper is free and can run locally. In `stored` mode the runtime only signs
 * WAVs that were generated ahead of time and uploaded to the private bucket;
 * this is the recommended mode for timed Hören. `local` mode additionally
 * enables an explicitly configured Piper binary/model for on-demand audio in
 * a self-hosted Node runtime.
 */
export function getPiperAudioConfig(): PiperAudioProviderConfig | null {
  if (!enabled("PIPER_AUDIO_ENABLED")) return null;

  const mode =
    process.env.PIPER_AUDIO_MODE?.trim().toLowerCase() === "local"
      ? "local"
      : "stored";
  const binary = process.env.PIPER_AUDIO_BIN?.trim() || null;
  const models: Record<AudioLocale, string | null> = {
    "de-DE": process.env.PIPER_MODEL_DE?.trim() || null,
    "tr-TR": process.env.PIPER_MODEL_TR?.trim() || null,
  };
  if (mode === "local" && (!binary || !models["de-DE"])) return null;

  return {
    provider: "piper-local",
    mode,
    binary,
    models,
    outputFormat: PIPER_OUTPUT_FORMAT,
    voices: {
      "de-DE": validVoice(
        process.env.PIPER_AUDIO_VOICE_DE,
        DEFAULT_PIPER_VOICES["de-DE"],
      ),
      "tr-TR": validVoice(
        process.env.PIPER_AUDIO_VOICE_TR,
        DEFAULT_PIPER_VOICES["tr-TR"],
      ),
    },
  };
}

function validEdgeRate(value: string | undefined) {
  return value && /^(?:default|[+-](?:0|[1-9][0-9]?|100)%)$/.test(value)
    ? value
    : DEFAULT_EDGE_TTS_RATE;
}

function validEdgePitch(value: string | undefined) {
  return value && /^(?:default|[+-](?:0|[1-9][0-9]?|100)(?:Hz|%))$/.test(value)
    ? value
    : DEFAULT_EDGE_TTS_PITCH;
}

function validEdgeVolume(value: string | undefined) {
  return value && /^(?:default|[+-](?:0|[1-9][0-9]?|100)%)$/.test(value)
    ? value
    : DEFAULT_EDGE_TTS_VOLUME;
}

function edgeTimeoutMs(value: string | undefined) {
  const parsed = Number(value);
  return Number.isFinite(parsed)
    ? Math.min(Math.max(Math.trunc(parsed), 5_000), 60_000)
    : 20_000;
}

/**
 * Edge's online neural voices are enabled explicitly for server-side audio.
 * When selected for listening, the transcript is read only through the
 * server-only secret boundary and the resulting MP3 is content-addressed and
 * stored in the private bucket before a signed URL is returned.
 */
export function getEdgeTtsAudioConfig(): EdgeTtsAudioProviderConfig | null {
  if (!enabled("EDGE_TTS_ENABLED")) return null;
  return {
    provider: "edge-tts",
    outputFormat: EDGE_TTS_OUTPUT_FORMAT,
    voices: {
      "de-DE": validVoice(
        process.env.EDGE_TTS_VOICE_DE,
        DEFAULT_EDGE_TTS_VOICES["de-DE"],
      ),
      "tr-TR": validVoice(
        process.env.EDGE_TTS_VOICE_TR,
        DEFAULT_EDGE_TTS_VOICES["tr-TR"],
      ),
    },
    rate: validEdgeRate(process.env.EDGE_TTS_RATE),
    pitch: validEdgePitch(process.env.EDGE_TTS_PITCH),
    volume: validEdgeVolume(process.env.EDGE_TTS_VOLUME),
    timeoutMs: edgeTimeoutMs(process.env.EDGE_TTS_TIMEOUT_MS),
  };
}

export function getAudioRuntimeConfig(
  use: AudioUse = "pronunciation",
): AudioRuntimeConfig | null {
  const requested = process.env.AUDIO_PROVIDER?.trim().toLowerCase();
  const azure = getAudioProviderConfig();
  const piper = getPiperAudioConfig();
  const edge = getEdgeTtsAudioConfig();
  if (use === "listening") {
    if (requested === "azure-speech") return azure;
    if (requested === "piper-local") return piper;
    if (requested === "edge-tts") return edge;
    return piper ?? azure;
  }
  if (requested === "azure-speech") return azure;
  if (requested === "piper-local") return piper;
  if (requested === "edge-tts") return edge;
  return azure ?? edge ?? piper;
}

/** Resolve the voice that belongs to the requested audio use. */
export function resolveAudioVoice(
  locale: AudioLocale,
  use: AudioUse = "pronunciation",
) {
  const config = getAudioRuntimeConfig(use);
  return (
    config?.voices[locale] ??
    (locale === "de-DE" ? "de-DE-KatjaNeural" : "tr-TR-EmelNeural")
  );
}

function piperLocaleReady(
  config: PiperAudioProviderConfig,
  locale: AudioLocale,
) {
  return (
    config.mode === "local" && Boolean(config.binary && config.models[locale])
  );
}

function piperSynthesisReady(config: PiperAudioProviderConfig) {
  return piperLocaleReady(config, "de-DE") && piperLocaleReady(config, "tr-TR");
}

export function audioCapabilities() {
  const pronunciation = getAudioRuntimeConfig("pronunciation");
  const listening = getAudioRuntimeConfig("listening");
  const configured = Boolean(pronunciation || listening);
  const piperSynthesis =
    pronunciation?.provider === "piper-local" &&
    piperSynthesisReady(pronunciation);
  const edgeSynthesis = pronunciation?.provider === "edge-tts";
  return {
    listening: enabled("ENABLE_AUDIO") && Boolean(listening),
    transcription: false,
    synthesis:
      enabled("ENABLE_TTS") &&
      (pronunciation?.provider === "azure-speech" ||
        Boolean(piperSynthesis) ||
        Boolean(edgeSynthesis)),
    provider: pronunciation?.provider ?? null,
    listeningProvider: listening?.provider ?? null,
    browserFallback: true,
    reason: configured
      ? listening?.provider === "edge-tts"
        ? "Süreli Hören kayıtları doğrulanmış Edge-Amala MP3 klipleri olarak özel depoda tutulur."
        : pronunciation?.provider === "edge-tts"
          ? "Edge TTS telaffuz yardımcısı için etkin; süreli Hören kayıtları saklanan özel klipleri kullanır."
          : null
      : "Ses sağlayıcısı yapılandırılmadı. Hören kapalı; telaffuz için cihaz sesi kullanılabilir.",
  };
}

export function audioProvider(
  use: AudioUse = "pronunciation",
): AudioProvider | null {
  const config = getAudioRuntimeConfig(use);
  if (!config) return null;
  if (config.provider === "azure-speech")
    return new AzureSpeechProvider(config);
  if (config.provider === "edge-tts") return new EdgeTtsAudioProvider(config);
  if (config.binary && (config.models["de-DE"] || config.models["tr-TR"]))
    return new PiperLocalProvider(config);
  return null;
}

function normalizeText(text: string) {
  return text
    .normalize("NFC")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .trim();
}

function escapeXml(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/** Stable, bounded SSML for Azure Speech. User text is treated as text, not markup. */
export function buildAzureSsml(
  text: string,
  locale: AudioLocale,
  voice: string,
) {
  const normalized = normalizeText(text);
  if (!normalized || normalized.length > 4096)
    throw new AudioProviderError("Text length is outside the audio limit");
  if (!/^[A-Za-z0-9_-]{3,80}$/.test(voice))
    throw new AudioProviderError("Invalid audio voice");
  return `<speak version="1.0" xml:lang="${locale}" xmlns="http://www.w3.org/2001/10/synthesis"><voice name="${voice}"><prosody rate="0%">${escapeXml(normalized)}</prosody></voice></speak>`;
}

export function audioContentHash(input: {
  sourceKey: string;
  text: string;
  locale: AudioLocale;
  voice: string;
  outputFormat?: string;
  rate?: string;
  pitch?: string;
  volume?: string;
}) {
  const payload: Record<string, string> = {
    sourceKey: input.sourceKey,
    text: normalizeText(input.text),
    locale: input.locale,
    voice: input.voice,
    outputFormat: input.outputFormat ?? AZURE_OUTPUT_FORMAT,
  };
  if (input.rate !== undefined) payload.rate = input.rate;
  if (input.pitch !== undefined) payload.pitch = input.pitch;
  if (input.volume !== undefined) payload.volume = input.volume;
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export function audioAssetId(input: {
  sourceKey: string;
  text: string;
  locale: AudioLocale;
  voice: string;
  outputFormat?: string;
  rate?: string;
  pitch?: string;
  volume?: string;
}) {
  return audioContentHash(input);
}

class AzureSpeechProvider implements AudioProvider {
  constructor(private readonly config: AudioProviderConfig) {}

  async synthesize(
    text: string,
    assetId: string,
    options: AudioSynthesisOptions = {},
  ): Promise<SynthesizedAudio> {
    const locale = options.locale ?? "de-DE";
    const voice = options.voice ?? this.config.voices[locale];
    const ssml = buildAzureSsml(text, locale, voice);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    let response: Response;
    try {
      response = await fetch(this.config.endpoint, {
        method: "POST",
        headers: {
          Accept: "audio/mpeg",
          "Content-Type": "application/ssml+xml",
          "Ocp-Apim-Subscription-Key": this.config.key,
          "X-Microsoft-OutputFormat": this.config.outputFormat,
          "User-Agent": "deutsche-kater-audio/5.2",
        },
        body: ssml,
        signal: controller.signal,
        cache: "no-store",
      });
    } catch {
      throw new AudioProviderError();
    } finally {
      clearTimeout(timeout);
    }
    if (!response.ok) throw new AudioProviderError();
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.byteLength) throw new AudioProviderError();
    const contentHash = audioContentHash({
      sourceKey: assetId,
      text,
      locale,
      voice,
      outputFormat: this.config.outputFormat,
    });
    return {
      id: assetId,
      storagePath: options.storagePath ?? `${assetId}.mp3`,
      mimeType: "audio/mpeg",
      byteLength: bytes.byteLength,
      locale,
      voice,
      provider: "azure-speech",
      contentHash,
      bytes,
    };
  }

  async transcribe(asset: AudioAsset): Promise<string> {
    void asset;
    throw new AudioProviderError("STT is not enabled for this provider");
  }
}

function runEdgeTts(
  config: EdgeTtsAudioProviderConfig,
  locale: AudioLocale,
  voice: string,
  text: string,
  outputPath: string,
) {
  const tts = new EdgeTTS({
    voice,
    lang: locale,
    outputFormat: config.outputFormat,
    saveSubtitles: false,
    rate: config.rate,
    pitch: config.pitch,
    volume: config.volume,
    timeout: config.timeoutMs,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const synthesis = tts.ttsPromise(text, outputPath).then(() => undefined);
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new AudioProviderError()),
      config.timeoutMs,
    );
  });
  return Promise.race([synthesis, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

class EdgeTtsAudioProvider implements AudioProvider {
  constructor(private readonly config: EdgeTtsAudioProviderConfig) {}

  async synthesize(
    text: string,
    assetId: string,
    options: AudioSynthesisOptions = {},
  ): Promise<SynthesizedAudio> {
    const locale = options.locale ?? "de-DE";
    const voice = options.voice ?? this.config.voices[locale];
    const normalized = normalizeText(text);
    if (!normalized || normalized.length > 4096)
      throw new AudioProviderError("Text length is outside the audio limit");
    if (!/^[A-Za-z0-9_-]{3,80}$/.test(voice))
      throw new AudioProviderError("Invalid audio voice");

    const dir = await mkdtemp(join(tmpdir(), "deutscher-kater-edge-"));
    const outputPath = join(dir, "audio.mp3");
    try {
      await runEdgeTts(this.config, locale, voice, normalized, outputPath);
      const bytes = new Uint8Array(await readFile(outputPath));
      if (!bytes.byteLength) throw new AudioProviderError();
      const contentHash = audioContentHash({
        sourceKey: assetId,
        text: normalized,
        locale,
        voice,
        outputFormat: this.config.outputFormat,
        rate: this.config.rate,
        pitch: this.config.pitch,
        volume: this.config.volume,
      });
      return {
        id: assetId,
        storagePath: options.storagePath ?? `${assetId}.mp3`,
        mimeType: "audio/mpeg",
        byteLength: bytes.byteLength,
        locale,
        voice,
        provider: "edge-tts",
        contentHash,
        bytes,
      };
    } catch (error) {
      if (error instanceof AudioProviderError) throw error;
      throw new AudioProviderError();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  async transcribe(asset: AudioAsset): Promise<string> {
    void asset;
    throw new AudioProviderError("STT is not enabled for this provider");
  }
}

function runPiper(
  binary: string,
  model: string,
  text: string,
  outputPath: string,
) {
  const timeoutMs = Math.min(
    Math.max(Number(process.env.PIPER_AUDIO_TIMEOUT_MS) || 15_000, 1_000),
    60_000,
  );
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const child = spawn(
      binary,
      ["--model", model, "--output-file", outputPath],
      { stdio: ["pipe", "ignore", "ignore"] },
    );
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      reject(new AudioProviderError());
    }, timeoutMs);
    const fail = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      reject(new AudioProviderError());
    };
    child.once("error", fail);
    child.once("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (code === 0) resolve();
      else reject(new AudioProviderError());
    });
    child.stdin.end(`${text}\n`);
  });
}

class PiperLocalProvider implements AudioProvider {
  constructor(private readonly config: PiperAudioProviderConfig) {}

  async synthesize(
    text: string,
    assetId: string,
    options: AudioSynthesisOptions = {},
  ): Promise<SynthesizedAudio> {
    const locale = options.locale ?? "de-DE";
    const voice = options.voice ?? this.config.voices[locale];
    const model = this.config.models[locale];
    const binary = this.config.binary;
    const normalized = normalizeText(text);
    if (!normalized || normalized.length > 4096)
      throw new AudioProviderError("Text length is outside the audio limit");
    if (!model || !binary)
      throw new AudioProviderError(
        "Piper model is not configured for this locale",
      );

    const dir = await mkdtemp(join(tmpdir(), "deutscher-kater-piper-"));
    const outputPath = join(dir, "audio.wav");
    try {
      await runPiper(binary, model, normalized, outputPath);
      const bytes = new Uint8Array(await readFile(outputPath));
      if (!bytes.byteLength) throw new AudioProviderError();
      const contentHash = audioContentHash({
        sourceKey: assetId,
        text: normalized,
        locale,
        voice,
        outputFormat: this.config.outputFormat,
      });
      return {
        id: assetId,
        storagePath: options.storagePath ?? `${assetId}.wav`,
        mimeType: "audio/wav",
        byteLength: bytes.byteLength,
        locale,
        voice,
        provider: "piper-local",
        contentHash,
        bytes,
      };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  async transcribe(asset: AudioAsset): Promise<string> {
    void asset;
    throw new AudioProviderError("STT is not enabled for this provider");
  }
}
