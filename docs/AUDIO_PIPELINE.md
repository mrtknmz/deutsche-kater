# Audio pipeline

The current Production path uses Microsoft's free Edge neural service with the
German `de-DE-AmalaNeural` voice for both pronunciation and timed Hören. The
60 Goethe Hören clips in sets `GOE-FULL-01` and `GOE-FULL-02` are generated
server-side from the protected task transcripts, uploaded as content-addressed
MP3 objects to the private `audio-private` Supabase bucket, and served through
ten-minute signed URLs. The transcript remains server-only; the browser sees
only the signed audio URL and metadata needed for playback.

Piper remains a supported compatibility path for self-hosted or previously
provisioned deployments, but it is not selected by the current Production
configuration. Its model files stay outside the repository and must never be
committed.

The same provider abstraction supports Azure Speech and Microsoft's Edge
neural voices for on-demand MP3 synthesis. Edge TTS uses the MIT-licensed
`node-edge-tts` adapter and the online Edge Read Aloud service; it requires no
Speech key, but it is an external service and can be rate-limited or changed
outside this application. The default pronunciation profile is the verified
Schlafen-Lernen profile: `de-DE-AmalaNeural` at `-6%` rate, `-3Hz` pitch and
`+0%` volume, with `de-DE` SSML language and
`audio-24khz-96kbitrate-mono-mp3` output. Piper can also run on a self-hosted Node worker when
`PIPER_AUDIO_MODE=local`, `PIPER_AUDIO_BIN`, and locale model paths are set;
Vercel should use stored Piper assets because serverless functions do not carry
the model files. The voice and output format are part of the content hash, so
changing either creates a new immutable asset instead of silently changing an
exam clip. Edge prosody settings are also part of that hash.

The browser never receives a Speech key, SSML, transcript or Storage object
path. An authenticated route checks the member, run, set, task and Hören
section, reads the transcript through the service-role boundary, and either
signs a stored asset or synthesizes only on a cache miss. `audio_assets` stores
only provider/voice/hash metadata and is unreadable by `anon` and
`authenticated`. Hören transcript review remains governed by the existing
complete-section review RPC.

The free stored integration uses these server-only variables:

```text
AUDIO_PROVIDER=edge-tts      # Edge-Amala pronunciation and timed Hören
AUDIO_STORAGE_BUCKET=audio-private
EDGE_TTS_ENABLED=true
EDGE_TTS_VOICE_DE=de-DE-AmalaNeural
EDGE_TTS_VOICE_TR=tr-TR-EmelNeural
EDGE_TTS_RATE=-6%
EDGE_TTS_PITCH=-3Hz
EDGE_TTS_VOLUME=+0%
EDGE_TTS_TIMEOUT_MS=20000
PIPER_AUDIO_ENABLED=false   # compatibility path; not selected by current Production
PIPER_AUDIO_MODE=stored
PIPER_AUDIO_VOICE_DE=de_DE-thorsten-medium
PIPER_AUDIO_VOICE_TR=tr_TR-dfki-medium
ENABLE_AUDIO=true              # current Production has 60 private Edge Hören clips
ENABLE_TTS=true                # server TTS when available; browser fallback otherwise
ENABLE_STT=false               # no STT claim is made by this release
```

Apply `database/81_audio_runtime.sql`, `database/82_audio_piper_runtime.sql`
and `database/83_audio_edge_runtime.sql` before enabling the flags and verify that
the private bucket exists. The SQL migrations create the bucket row when the
Supabase Storage schema is available; object upload and signing still happen
only with the server service-role client. In the current Production release,
the protected Edge batch was generated from the server-only simulation-secret
boundary and uploaded before `ENABLE_AUDIO` was enabled. The batch input and
operator authorization are not committed.

For a separate Piper compatibility deployment, the input contains the
server-only transcript and must stay outside the repository; use the protected
operator procedure with `tools/piper_audio_extract.mjs`,
`tools/piper_audio.py` and `tools/piper_audio_upload.mjs`. The generated manifest
omits transcript text. The first request for an uploaded clip only creates a
signed URL; later requests reuse the content-addressed object. If a manifest
entry is missing, the Hören route returns a recoverable error and never returns
the transcript.

The runtime selects these paths by audio use: `AUDIO_PROVIDER=edge-tts` with
`ENABLE_AUDIO=true` selects the stored Edge-Amala Hören clips and the same Edge
provider for pronunciation. `PIPER_AUDIO_ENABLED` remains an independent
compatibility switch and is disabled in current Production. The pronunciation
form preloads a signed clip
after the learner pauses typing, so pressing `Dinle` starts the prepared server
audio in the same user gesture; if a browser still blocks autoplay, the native
player remains visible with an explicit recovery message.

For the current Production release, the protected operator batch generated the
60 Edge-Amala MP3 objects before `ENABLE_AUDIO` was enabled. The batch input was
read through the server-only simulation-secret boundary; no transcript, token or
raw provider response was stored in the repository or sent to the browser. The
Goethe UI reports that Edge-Amala Hören is ready while transcript review remains
closed until the complete Hören section is submitted.

For a self-hosted local synthesis worker, add:

```text
PIPER_AUDIO_MODE=local
PIPER_AUDIO_BIN=/absolute/path/to/piper
PIPER_MODEL_DE=/absolute/path/to/de_DE-thorsten-medium.onnx
PIPER_MODEL_TR=/absolute/path/to/tr_TR-dfki-medium.onnx
```

Azure remains useful for on-demand pronunciation because it provides explicit
German and Turkish locale voices, SSML, stable output formats and private
networking. Google Cloud TTS is a viable alternative if the project already
standardizes on Google credentials; keep the same provider interface and do
not mix voices within a frozen Hören set. OpenAI TTS is suitable for an
on-demand tutor pronunciation helper, but it is not used as a silent fallback
for timed Hören: changing voice/model would change the listening construct and
invalidate cached assessment audio. STT is intentionally separate and remains
disabled until a recording consent, retention and review policy is approved.

The pronunciation helper can use the browser Web Speech API when server TTS is
unavailable. That fallback is device-dependent and is never used for timed
Hören. A missing Edge asset, disabled flag, missing bucket or provider failure returns
a stable recoverable error and never falls back to the transcript.
