import { afterEach, describe, expect, it, vi } from "vitest";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  audioAssetId,
  audioCapabilities,
  audioProvider,
  buildAzureSsml,
  EDGE_TTS_OUTPUT_FORMAT,
  getEdgeTtsAudioConfig,
  getPiperAudioConfig,
  PIPER_OUTPUT_FORMAT,
  resolveAudioVoice,
} from "@/lib/audio/provider";

vi.mock("node-edge-tts", () => ({
  EdgeTTS: class {
    async ttsPromise(_text: string, outputPath: string) {
      await writeFile(outputPath, Buffer.from("ID3-edge-audio"));
    }
  },
}));

const audioEnv = [
  "AZURE_SPEECH_KEY",
  "AZURE_SPEECH_REGION",
  "AZURE_SPEECH_ENDPOINT",
  "AZURE_SPEECH_VOICE_DE",
  "AZURE_SPEECH_VOICE_TR",
  "AUDIO_PROVIDER",
  "PIPER_AUDIO_ENABLED",
  "PIPER_AUDIO_MODE",
  "PIPER_AUDIO_BIN",
  "PIPER_MODEL_DE",
  "PIPER_MODEL_TR",
  "PIPER_AUDIO_VOICE_DE",
  "PIPER_AUDIO_VOICE_TR",
  "EDGE_TTS_ENABLED",
  "EDGE_TTS_VOICE_DE",
  "EDGE_TTS_VOICE_TR",
  "EDGE_TTS_RATE",
  "EDGE_TTS_PITCH",
  "EDGE_TTS_VOLUME",
  "EDGE_TTS_TIMEOUT_MS",
  "ENABLE_AUDIO",
  "ENABLE_STT",
  "ENABLE_TTS",
] as const;
const saved = new Map<string, string | undefined>();

afterEach(() => {
  vi.restoreAllMocks();
  for (const key of audioEnv) {
    if (!saved.has(key)) saved.set(key, process.env[key]);
    const value = saved.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  saved.clear();
});

function configure() {
  for (const key of audioEnv) saved.set(key, process.env[key]);
  process.env.AZURE_SPEECH_KEY = "test-speech-key";
  process.env.AZURE_SPEECH_REGION = "westeurope";
  process.env.ENABLE_AUDIO = "true";
  process.env.ENABLE_TTS = "true";
}

describe("audio provider boundary", () => {
  it("escapes learner text and keeps SSML voice-controlled", () => {
    const ssml = buildAzureSsml(
      "<script>alert('x')</script> & hören",
      "de-DE",
      "de-DE-KatjaNeural",
    );
    expect(ssml).toContain("&lt;script&gt;");
    expect(ssml).toContain("&amp; hören");
    expect(ssml).toContain('name="de-DE-KatjaNeural"');
    expect(ssml).not.toContain("<script>");
  });

  it("requires both the feature flag and a complete provider config", () => {
    configure();
    expect(audioCapabilities()).toMatchObject({
      listening: true,
      synthesis: true,
      transcription: false,
      provider: "azure-speech",
    });
    delete process.env.AZURE_SPEECH_KEY;
    expect(audioCapabilities().listening).toBe(false);
  });

  it("content-addresses locale, voice and source text", () => {
    const base = {
      sourceKey: "GOE-FULL-01-H1-01",
      text: "Der Zug fährt heute.",
      locale: "de-DE" as const,
      voice: "de-DE-KatjaNeural",
    };
    expect(audioAssetId(base)).toBe(audioAssetId({ ...base }));
    expect(audioAssetId(base)).not.toBe(
      audioAssetId({ ...base, text: "Der Zug fährt morgen." }),
    );
    expect(audioAssetId(base)).not.toBe(
      audioAssetId({ ...base, locale: "tr-TR", voice: "tr-TR-EmelNeural" }),
    );
  });

  it("sends only server-side Azure headers and returns audio bytes", async () => {
    configure();
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      expect(new Headers(init.headers).get("Ocp-Apim-Subscription-Key")).toBe(
        "test-speech-key",
      );
      expect(init.body).toContain('xml:lang="tr-TR"');
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await audioProvider()!.synthesize("Merhaba", "asset-1", {
      locale: "tr-TR",
    });
    expect(result.mimeType).toBe("audio/mpeg");
    expect(result.byteLength).toBe(3);
    expect(result.bytes).toEqual(new Uint8Array([1, 2, 3]));
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("enables free stored Piper listening without enabling transcript synthesis", () => {
    for (const key of audioEnv) saved.set(key, process.env[key]);
    process.env.AUDIO_PROVIDER = "piper-local";
    process.env.PIPER_AUDIO_ENABLED = "true";
    process.env.PIPER_AUDIO_MODE = "stored";
    process.env.ENABLE_AUDIO = "true";
    process.env.ENABLE_TTS = "true";
    delete process.env.AZURE_SPEECH_KEY;
    delete process.env.AZURE_SPEECH_REGION;

    expect(getPiperAudioConfig()).toMatchObject({
      provider: "piper-local",
      mode: "stored",
      outputFormat: PIPER_OUTPUT_FORMAT,
    });
    expect(audioCapabilities()).toMatchObject({
      listening: true,
      synthesis: false,
      transcription: false,
      provider: "piper-local",
    });
    expect(audioProvider()).toBeNull();
  });

  it("keeps Piper and Azure assets content-addressed separately", () => {
    const source = {
      sourceKey: "GOE-FULL-01-H1-01",
      text: "Der Zug fährt heute.",
      locale: "de-DE" as const,
      voice: "de_DE-thorsten-medium",
    };
    expect(
      audioAssetId({ ...source, outputFormat: PIPER_OUTPUT_FORMAT }),
    ).not.toBe(audioAssetId({ ...source, voice: "de-DE-KatjaNeural" }));
  });

  it("uses Edge neural voices for pronunciation and listening when selected", async () => {
    for (const key of audioEnv) saved.set(key, process.env[key]);
    process.env.AUDIO_PROVIDER = "edge-tts";
    process.env.EDGE_TTS_ENABLED = "true";
    process.env.EDGE_TTS_VOICE_DE = "de-DE-AmalaNeural";
    process.env.EDGE_TTS_RATE = "+0%";
    process.env.EDGE_TTS_PITCH = "-3Hz";
    process.env.EDGE_TTS_VOLUME = "+0%";
    process.env.ENABLE_AUDIO = "true";
    process.env.ENABLE_TTS = "true";
    delete process.env.AZURE_SPEECH_KEY;
    delete process.env.AZURE_SPEECH_REGION;

    expect(getEdgeTtsAudioConfig()).toMatchObject({
      provider: "edge-tts",
      outputFormat: EDGE_TTS_OUTPUT_FORMAT,
      voices: { "de-DE": "de-DE-AmalaNeural" },
      rate: "+0%",
      pitch: "-3Hz",
    });
    expect(audioCapabilities()).toMatchObject({
      listening: true,
      synthesis: true,
      provider: "edge-tts",
      listeningProvider: "edge-tts",
    });

    const result = await audioProvider()!.synthesize(
      "Guten Morgen",
      "asset-edge",
      { locale: "de-DE" },
    );
    expect(result).toMatchObject({
      provider: "edge-tts",
      mimeType: "audio/mpeg",
      storagePath: "asset-edge.mp3",
      voice: "de-DE-AmalaNeural",
    });
    expect(result.byteLength).toBeGreaterThan(0);
    expect(Buffer.from(result.bytes).toString()).toBe("ID3-edge-audio");
    expect(audioProvider("listening")).not.toBeNull();
  });

  it("keeps stored Piper listening available when explicitly selected", () => {
    for (const key of audioEnv) saved.set(key, process.env[key]);
    process.env.AUDIO_PROVIDER = "edge-tts";
    process.env.EDGE_TTS_ENABLED = "true";
    process.env.PIPER_AUDIO_ENABLED = "true";
    process.env.PIPER_AUDIO_MODE = "stored";
    process.env.ENABLE_AUDIO = "true";
    process.env.ENABLE_TTS = "true";
    delete process.env.AZURE_SPEECH_KEY;
    delete process.env.AZURE_SPEECH_REGION;

    expect(audioCapabilities()).toMatchObject({
      listening: true,
      listeningProvider: "edge-tts",
      synthesis: true,
      provider: "edge-tts",
    });
    expect(audioProvider()).not.toBeNull();
    expect(audioProvider("listening")).not.toBeNull();
  });

  it("uses the selected Edge voice and prosody for listening hashes", () => {
    for (const key of audioEnv) saved.set(key, process.env[key]);
    process.env.AUDIO_PROVIDER = "edge-tts";
    process.env.EDGE_TTS_ENABLED = "true";
    process.env.PIPER_AUDIO_ENABLED = "true";
    process.env.PIPER_AUDIO_MODE = "stored";
    delete process.env.AZURE_SPEECH_KEY;
    delete process.env.AZURE_SPEECH_REGION;

    expect(resolveAudioVoice("de-DE", "pronunciation")).toBe(
      "de-DE-AmalaNeural",
    );
    expect(resolveAudioVoice("de-DE", "listening")).toBe("de-DE-AmalaNeural");
  });

  it("defaults to the verified Schlafen-Lernen Edge prosody", () => {
    for (const key of audioEnv) saved.set(key, process.env[key]);
    process.env.AUDIO_PROVIDER = "edge-tts";
    process.env.EDGE_TTS_ENABLED = "true";
    delete process.env.EDGE_TTS_RATE;
    delete process.env.EDGE_TTS_PITCH;
    delete process.env.EDGE_TTS_VOLUME;

    expect(getEdgeTtsAudioConfig()).toMatchObject({
      provider: "edge-tts",
      voices: { "de-DE": "de-DE-AmalaNeural" },
      rate: "-6%",
      pitch: "-3Hz",
      volume: "+0%",
    });
  });

  it("includes Edge prosody in the content address", () => {
    const source = {
      sourceKey: "tutor-pronunciation",
      text: "Guten Morgen.",
      locale: "de-DE" as const,
      voice: "de-DE-AmalaNeural",
      outputFormat: EDGE_TTS_OUTPUT_FORMAT,
    };
    expect(audioAssetId({ ...source, rate: "+0%", pitch: "-3Hz" })).not.toBe(
      audioAssetId({ ...source, rate: "+0%", pitch: "+0Hz" }),
    );
  });

  it("runs a configured local Piper binary and returns WAV bytes", async () => {
    for (const key of audioEnv) saved.set(key, process.env[key]);
    const directory = await mkdtemp(
      join(tmpdir(), "deutscher-kater-audio-test-"),
    );
    const binary = join(directory, "fake-piper");
    await writeFile(
      binary,
      "#!/usr/bin/env node\n" +
        "const fs = require('node:fs');\n" +
        "const i = process.argv.indexOf('--output-file');\n" +
        "process.stdin.resume();\n" +
        "process.stdin.on('end', () => fs.writeFileSync(process.argv[i + 1], Buffer.from('RIFFfake-wav')));\n",
    );
    await chmod(binary, 0o755);
    process.env.AUDIO_PROVIDER = "piper-local";
    process.env.PIPER_AUDIO_ENABLED = "true";
    process.env.PIPER_AUDIO_MODE = "local";
    process.env.PIPER_AUDIO_BIN = binary;
    process.env.PIPER_MODEL_DE = "/tmp/de-model.onnx";
    process.env.PIPER_MODEL_TR = "/tmp/tr-model.onnx";
    process.env.ENABLE_AUDIO = "true";
    process.env.ENABLE_TTS = "true";
    delete process.env.AZURE_SPEECH_KEY;
    delete process.env.AZURE_SPEECH_REGION;

    try {
      expect(audioCapabilities()).toMatchObject({
        listening: true,
        synthesis: true,
        provider: "piper-local",
      });
      const provider = audioProvider();
      expect(provider).not.toBeNull();
      const result = await provider!.synthesize("Guten Morgen", "asset-1", {
        locale: "de-DE",
        voice: "de_DE-thorsten-medium",
      });
      expect(result).toMatchObject({
        provider: "piper-local",
        mimeType: "audio/wav",
        storagePath: "asset-1.wav",
      });
      expect(result.byteLength).toBeGreaterThan(0);
      expect(Buffer.from(result.bytes).toString()).toBe("RIFFfake-wav");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
