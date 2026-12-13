# Deutsch Master Runtime Test Report

**Run date:** 2026-09-11  
**Scope:** runtime v5.2 application and database overlay

**Latest verification:** 2026-10-01 — Production `dpl_3tEMHPTPcQJ26Ez3p6MntfFYmQjJ`
is READY and the canonical `https://deutscher-kater.vercel.app` alias points to
it. Authenticated translator/search smoke and responsive popup checks passed.
The corrected Preview deployment is `dpl_9VeSZLQhcb7G17vCVcipddiWJRtc`.

## Production learner-state reset — 2026-09-14

- The authorized reset removed all Production learner progress rows from
  objective mastery/SRS, error state, review events, exercise attempts,
  assessment runs/scores, simulation attempts, study sessions and generated
  daily plans.
- Production now has zero rows in those progress tables and zero daily-plan
  items. Profiles, memberships, study preferences, curriculum/content and
  tutor conversation history remain intact; stale tutor summaries were cleared.
- Before reset, Production contained 9 objective-state rows, 3 error-state
  rows, 2 review events, 8 exercise attempts, 3 assessment runs, 32
  simulation attempts and 4 daily plans.

## Current feature change — 2026-09-13

- Chat Mode is an explicit third AI Tutor mode. It accepts general questions
  outside the current objective, reads only a bounded recent tutor tail, and
  cannot write curriculum, mastery, review or exam state.
- Chat Mode uses the existing `GROQ_API_KEY` and the isolated
  `GROQ_MODEL_CHAT=qwen/qwen3.6-27b` route. It has no OpenRouter or Cloudflare
  fallback; Learn, Exam and grader chains are unchanged.
- Hosted Preview diagnosis found the Groq on-demand OTPM ceiling of 1000 for
  this model; Chat Mode now uses a bounded 800-token non-stream generation
  path with retry, while Learn and Exam retain their existing stream path.
- Provider failure logs now retain only allowlisted error metadata
  (`name`, `code`, `type`, `statusCode`, `retryable`); error messages, bodies,
  causes, stacks and learner text are excluded.
- `database/99_chat_mode.sql` was applied to the Preview and Production
  Supabase projects. It broadens the trusted tutor-turn mode allowlist to
  include `chat` and rejects cross-mode request-ID replays.
- Local Playwright mobile checks cover 320, 360, 390, 412 and 768 px. The
  search control remains inside the 66 px mobile topbar, is at most 44 px high,
  the command input stays inside the viewport, and no horizontal overflow is
  present. Evidence: `artifacts/mobile-tests/2026-09-13-chat-mode-mobile.json`.
- Chat Mode scroll alignment is covered at 390×844: sticky topbar, one-row
  mode controls, visible latest reply, static mobile composer and zero
  horizontal overflow.
- Local full E2E: 14/14 passed. Local Chat Mode response: provider `groq`, model
  `qwen/qwen3.6-27b`, completed NDJSON `done` event without visible reasoning.
- Latest Preview deployment: `dpl_E1rDxMTvqKYGgg42F5a9x7xwgCs5` READY at
  `https://deutscher-kater-e40wa6r8s-mert-ks-projects.vercel.app`;
  authenticated Chat Mode proof, unauthenticated smoke and error-level log
  query passed. Astra final release gate: PASS.
- Production deployment `dpl_FmEewZMhpMrs6AesVLCUJrmgi8HS` is READY at
  `https://deutscher-kater-q7gyzabfd-mert-ks-projects.vercel.app` and is aliased
  to `https://deutscher-kater.vercel.app`.

## Final Astra gate and canonical Production promotion — 2026-09-19

- Astra PASS confirmed the current Preview evidence, Chat-only Groq routing,
  mode isolation/replay guard, safe error logs, RLS and authoritative state,
  mobile/TTS scope, content-security overlay and post-reset zero-state.
- The same source was deployed with Production environment variables as
  `dpl_FmEewZMhpMrs6AesVLCUJrmgi8HS` and Vercel aliased it to the canonical
  domain. The Preview hostname was not aliased directly.
- Canonical unauthenticated smoke passed: `/login` 200, protected pages 307 to
  `/login`, protected APIs 401; the last-ten-minute Production error log query
  returned no logs.
- Post-deploy Production database verification remains zero for all learner
  progress/plan/tutor tables, with profiles/preferences/members preserved at 3.

## Frozen handoff and overlay integrity

- The frozen handoff passes `python3 tools/verify_handoff.py` with 50 payload files, 131 resolved references, 310 objectives, dependency counts `191/309/1166`, and simulation counts `2+8` with `128+24` tasks.
- The working runtime tree passes `python3 tools/verify_runtime_overlay.py` with the frozen manifest boundary, runtime source credential scan, JSON/PDF checks and archived-baseline checks.
- Running the frozen verifier directly from the working runtime tree is not the release evidence: the tree contains intentional runtime files and installed dependencies outside the frozen archive. The original verifier and manifest remain preserved under `artifacts/handoff-originals/`.

## Database

The active `database/install_and_test.sh` was previously run against a fresh isolated PostgreSQL 17 database with synthetic Auth fixtures. The audio forward migrations `82_audio_piper_runtime.sql` and `83_audio_edge_runtime.sql` were then applied to that isolated runtime, followed by the schema and audio security tests.

Result: the full local runtime suites remain passing, including `AUDIO SECURITY TEST PASS` and `PIPER AUDIO SCHEMA TEST PASS`; the local SQL runner rechecked migrations 90, 92–98 with the synthetic member UUIDs.

The complete console capture is stored at `artifacts/db-test-results/deutsche_kater_clean_233115-clean-install.log`.

The clean install output includes passing checks for curriculum/dependency integrity, member and simulation isolation, deterministic eligibility and durable unlock, tutor RPCs, blind simulation submission and review gates, authoritative state controls, grading-lease fencing, and application security.

## Application checks

| Check                   | Result                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| `npm run lint`          | PASS                                                                                              |
| `npm run typecheck`     | PASS                                                                                              |
| `npm test`              | PASS — 67 tests in 7 files                                                                        |
| `npm run build`         | PASS — Next.js 16.3.4 production build                                                            |
| `npm run test:security` | PASS — client boundary scan                                                                       |
| `npm run test:e2e`      | PASS — 11 passed, 0 skipped, 0 flaky (isolated PostgreSQL/PostgREST harness, synthetic Auth only) |

The E2E suite covers unauthenticated route/mutation denial, non-member denial, live database-backed member routes, locked-topic payload protection, blind MCQ submission, simulation secret isolation, Exam Mode tutor behavior, safe preference mutation, responsive layouts at 390/820/1440px, and keyboard accessibility.

## Free audio/TTS validation — 2026-09-11

- `lib/audio/provider.ts` now supports `piper-local` and `edge-tts` alongside
  Azure. Stored mode serves only pre-generated private WAVs; local mode invokes
  a configured Piper binary/model on a cache miss; Edge uses the MIT-licensed
  `node-edge-tts` adapter with `de-DE-AmalaNeural` as the default German
  pronunciation voice. The output format, locale, voice, source text and Edge
  prosody remain part of the content hash.
- `tools/piper_audio_extract.mjs` exported 60 local Hören task transcripts to
  a mode-0600 temporary input file. `tools/piper_audio.py` then generated all
  60 valid mono 22050 Hz PCM16 WAVs from the official German Thorsten medium
  model in a protected temporary directory. Its manifest contains asset
  metadata and storage paths but omits transcript text.
  `tools/piper_audio_upload.mjs` uploads that manifest to the private bucket
  using a server-only service key without printing it.
- Unit coverage includes Azure header isolation, stored Piper capability
  gating, local Piper process execution, WAV output, Edge provider behavior and
  content-hash separation. The browser pronunciation helper uses locale-aware
  `speechSynthesis` only as a labeled fallback; it is not used for Hören.
- The Hören route still reads transcripts only on the server, returns a signed
  URL, and returns `AUDIO_ASSET_MISSING` when a stored clip is absent. Edge is
  explicitly disabled for timed Hören; migration 83 permits `edge-tts` MP3
  metadata for on-demand pronunciation while retaining stored Piper WAVs.

Piper assets and the protected transcript input are intentionally not committed
to this repository. Production now has the private `audio_assets` table,
`audio-private` bucket and `edge-tts` provider constraint; Edge TTS is enabled
for pronunciation only. Preview has the same server variables and a deliberately
environment-scoped `preview` test member; its authenticated smoke is now covered
on the protected preview hostname. The canonical Production member boundary is
unchanged.

## AI runtime evidence

The isolated local runtime evidence records a streamed Groq tutor response and a structured grader retry that persisted rubric feedback and deterministic state. Provider availability, quotas and credentials still require separate Preview/Production verification.

## Hosted release status

The Vercel project and deployment target are now named `deutscher-kater`. The latest remote builds completed `READY` after the Edge TTS integration:

- Preview: `https://deutscher-kater-aesalzgqm-mert-ks-projects.vercel.app` (`dpl_GRYfgA7mMVs5VQGmdSYCRovCcePP`)
- Production: `https://deutscher-kater-r7lx6n17a-mert-ks-projects.vercel.app` (`dpl_E9H6ac6kdhSDgv8ZWzpgVGxosxVP`)
- Primary project alias: `https://deutsche-kater.vercel.app`

The legacy alias `https://deutsche-kater.vercel.app` remains attached to the latest Production deployment for transition compatibility. Direct deployment hostnames are protected by Vercel Deployment Protection, so CLI-authenticated `vercel curl` is the deployment-level smoke path.

The hosted project and schema are reachable read-only, and the two Auth users have been provisioned and bootstrapped. Supabase runtime variables are configured in Vercel Preview and Production. `AUDIO_PROVIDER=edge-tts`, `EDGE_TTS_ENABLED=true`, `ENABLE_TTS=true` and the verified Amala/Emel prosody settings (`de-DE-AmalaNeural`, `-6%`, `-3Hz`, `+0%` for German) are configured in both environments; `ENABLE_AUDIO` remains off for timed Hören until stored Piper clips are provisioned.

The login brand logo is scoped to `200px` on desktop and `170px` below 760px. The login story now uses height-aware padding, a 34px logo-to-eyebrow gap and a 42px heading offset on desktop; the compact mobile values are 24px and 26px. At 1440×768, the full two-column login layout fits within the viewport without vertical overflow. The deployed CSS contains these responsive rules, and the production alias serves the new stylesheet.

## Hosted unauthenticated smoke — 2026-09-11

Command form: `npx vercel curl <url> --yes -- --silent --show-error --output <file> --write-out 'STATUS:%{http_code}'`.

| Target             | `/`             | `/login`                                                         | `/api/catalog`       | `/api/preferences`   | `/api/tutor`         |
| ------------------ | --------------- | ---------------------------------------------------------------- | -------------------- | -------------------- | -------------------- |
| Preview deployment | 307 to `/login` | 200; title `deutscher kater`, logo asset present                 | 401 `LOGIN_REQUIRED` | 401 `LOGIN_REQUIRED` | 401 `LOGIN_REQUIRED` |
| Production alias   | 307 to `/login` | 200; title `deutscher kater`, logo asset and updated CSS present | 401 `LOGIN_REQUIRED` | 401 `LOGIN_REQUIRED` | 401 `LOGIN_REQUIRED` |

Error-level Vercel log queries for both latest deployments returned `No logs found`; the smoke requests above produced no application errors. A real authenticated member session is still required for the full Preview/Production gate covering member login, RLS isolation, Dashboard/Today, curriculum/objective access, submissions, tutor Learn/Exam behavior, Goethe/FSP hubs and responsive layouts. The local E2E tokens are synthetic loopback tokens and cannot satisfy that hosted gate.

The refreshed deployment was checked with the same unauthenticated matrix:
Preview and Production both returned `/` 307, `/login` 200,
`/api/catalog` 401, `/api/preferences` 401 and `/api/audio/tts` 401. The latest
Preview deployment also returned `/login` 200 and `/api/catalog` 401, with the
Supabase origin present in `media-src`. Error-level log queries for both
deployments returned `No logs found`. After migration 82 and Piper asset upload,
repeat the authenticated Hören smoke and verify the signed WAV URL and
complete-section transcript gate.

## Hosted authenticated Edge TTS smoke — 2026-09-11

The existing authenticated member browser session loaded the refreshed
`https://deutsche-kater.vercel.app/tutor` page, submitted
`Guten Morgen, wie geht es dir heute?`, and received a private Supabase signed
MP3 URL. The production SQL Editor returned the content-addressed
`audio_assets` row with provider `edge-tts`, locale `de-DE`, voice
`de-DE-AmalaNeural`, `audio-24khz-96kbitrate-mono-mp3`, `audio/mpeg` and byte
length `42912`; the asset hash includes the verified `-6%` / `-3Hz` / `+0%`
prosody. The response CSP now allows the configured Supabase origin in
`media-src`, and the browser media element reached `readyState=4` with no
`MediaError`; its 3.576-second clip started from the native control.

The client keeps the server asset when Chrome refuses autoplay after the
network round trip, so it no longer replaces a valid Edge clip with a browser
voice. Preview's protected unauthenticated and authenticated smoke both passed
on the current deployment; its test account is scoped to Preview and is not
accepted by Production.

## Hosted read-only verification — 2026-09-11

The Supabase dashboard project `deutscher-kater` (`main`, production) was inspected through read-only SQL Editor queries. This is current hosted evidence and does not replace authenticated smoke testing.

- Runtime schema is present: `assessment_runs.deadline_at`, both grading claim-token columns, `finish_simulation_section(...)` and the tokenized `apply_learning_result(...)` overload are present.
- Frozen/runtime content is present: 310 objectives, 152 structured simulation tasks and 152 server-only simulation-secret rows.
- Client privilege boundary is present: `authenticated` has no table or column read privilege for `simulation_attempts` correctness/feedback or `simulation_task_secrets`, while the blind-choice and gated-review RPCs are executable.
- Audio privilege boundary is present: `audio_assets` has RLS enabled, `anon`
  and `authenticated` have no SELECT privilege, `service_role` can read it,
  and the `audio-private` bucket reports `public=false`.
- Before member bootstrap, the hosted state was empty. The supplied Auth UUIDs were then verified and the member bootstrap completed successfully: exactly two active `private_app_members` rows (`mert` and `kardelen`), two profiles and two default study-preference rows now exist. Learner state, assessment runs and attempts remain empty, as expected for a new installation.

Unauthenticated hosted checks pass on both the current Preview deployment and the Production alias as recorded above. A malformed login with a correctly matched Origin previously returned the expected `401 LOGIN_FAILED`. Production authenticated smoke is covered by the existing `mert` member session, and Preview authenticated smoke is covered by the owner-authorized Preview-only `preview` member in its separate Supabase project. The local E2E tokens remain synthetic loopback evidence and do not substitute for hosted GoTrue evidence.

## Current release refresh — 2026-09-11 (final hosted run)

This section supersedes older hosted-status paragraphs where they refer to
earlier deployment IDs or say that Production authentication is still pending.

- Frozen handoff and runtime overlay: `HANDOFF VERIFY PASS` and `RUNTIME OVERLAY VERIFY PASS`.
- Local database: clean PostgreSQL 17.10 install plus migrations 90 and 92–98 completed with `Deutsch Master v5.2 runtime - INSTALL + TEST PASS`, including `AUDIO SECURITY TEST PASS` and `PIPER AUDIO SCHEMA TEST PASS`.
- Local application: `npm run check` passed (lint, typecheck, 67 Vitest tests, production build and client-boundary scan); `npm run format:check` passed.
- Local browser suite: `npm run test:e2e` passed all 11 tests after starting the documented isolated database, PostgREST harness and Next server. This remains synthetic Auth evidence and does not stand in for hosted GoTrue.
- Latest Preview deployment: `https://deutscher-kater-aesalzgqm-mert-ks-projects.vercel.app`, deployment `dpl_GRYfgA7mMVs5VQGmdSYCRovCcePP`, `READY`.
- Latest Production deployment: `https://deutscher-kater-r7lx6n17a-mert-ks-projects.vercel.app`, deployment `dpl_E9H6ac6kdhSDgv8ZWzpgVGxosxVP`, `READY`; `https://deutsche-kater.vercel.app` is attached to this deployment.
- Current unauthenticated hosted matrix passed on Preview and Production: `/` redirects to `/login`, `/login` returns 200, and protected catalog/preferences/audio endpoints return 401. Latest deployment log queries returned no application error or warning entries.
- Production authenticated smoke passed with the existing `mert` member session. The member routes `/`, `/today`, `/curriculum`, `/practice`, `/progress`, `/tutor`, `/goethe`, `/fsp`, `/resources` and `/settings` rendered successfully; representative A1, A2, B1, B2.1, Goethe and FSP objectives rendered without answer-key leakage or desktop overflow. Production content QA was restored to its baseline after smoke-data cleanup (310 objectives, 1,550 content items, 721 exercises, 5 learner-state rows, 10 simulations, 32 attempts, all integrity/leak counters zero).
- Hosted Edge pronunciation smoke passed on Production with one-click prepared playback. The server returned a private signed MP3, the browser media element reached `readyState=4` with no media error, and the UI announced the configured German Edge voice. The client now prefetches after stable text input, uses the prepared asset on the same click and exposes a visible playback error instead of silently swallowing `play()` failures.
- Audio providers are independent: Edge TTS is used for pronunciation while stored/private Piper assets remain the only timed Hören source. Production has no uploaded Piper clips yet, so timed Hören remains correctly unavailable rather than falling back to Edge or exposing transcripts.
- Preview authentication: the owner-authorized Preview-only `preview` member was created in the Preview Supabase project with signup disabled. The current Preview session rendered `/`, `/today`, `/curriculum`, `/practice`, `/progress`, `/tutor`, `/goethe`, `/fsp`, `/resources`, `/settings` and six representative objective pages (`A1-AUS-001`, `A2-ZEI-006`, `B1-KII-001`, `B21-MIT-003`, `GOE-LES-001`, `FSP-LEX-001`) without login redirects or answer-key/secret-field leakage. The navigation displayed `Preview / Özel çalışma alanı` and `Merhaba, Preview.`.
- Production authentication: the existing `mert` session rendered the same member-route matrix and representative objectives on the production alias after the current deployment; all objective pages had no horizontal overflow.
- The preview-only handle is gated by `VERCEL_ENV=preview` plus `PREVIEW_TEST_MEMBER_ENABLED=true`; Production retains the canonical member boundary and does not accept that handle.

## Final release audit refresh — 2026-09-12

The release gate was re-run against the current workspace and the two latest
READY Vercel deployments. Because Deployment Protection is enabled, the
deployment-level command was used explicitly:
`vercel curl <path> --deployment <deployment-id> -- --output /dev/null --write-out 'STATUS:%{http_code}'`.

- Frozen handoff: `python3 tools/verify_handoff.py` returned `HANDOFF VERIFY PASS`.
- Runtime overlay: `python3 tools/verify_runtime_overlay.py` returned `RUNTIME OVERLAY VERIFY PASS`.
- Application: `npm run check` passed (lint, typecheck, 67 Vitest tests, Next production build and client-boundary scan); `npm run format:check` passed.
- Local browser/runtime: the isolated `npm run test:e2e` run passed all 11 tests.
- Database: migrations 90 and 92–98 passed again, including `AUDIO SECURITY TEST PASS` and `PIPER AUDIO SCHEMA TEST PASS`.
- Preview deployment `dpl_GRYfgA7mMVs5VQGmdSYCRovCcePP`: `/` 307, `/login` 200, `/api/catalog`, `/api/preferences`, `/api/tutor`, `/api/audio/tts` and `/api/simulations/audio` 401.
- Production deployment `dpl_E9H6ac6kdhSDgv8ZWzpgVGxosxVP`: the same 307/200/401 matrix.
- `vercel logs` for both deployments over the latest hour contained only informational request entries and no error-level records.

Timed Hören remains intentionally unavailable until verified private Piper WAV
clips are provisioned. The route reports the safe missing-asset state, does not
fall back to Edge pronunciation audio and does not expose the Hören transcript;
this is the documented audio-provider limitation, not a runtime error. Hosted
authenticated member and Edge pronunciation evidence remains in the preceding
sections.

## Human Teacher v15 content apply — 2026-09-12

The exact v15 content-only transaction was executed against the Production Supabase project (`deutscher-kater`, `main`) from `01_CONTENT_UPDATE_HUMAN_TEACHER_V15_FINAL.sql`. The pre-apply Production backup remains at `/Users/mert/Desktop/dm-production-backups/production_human_v72_pre_migration_20260911T112312Z.json`. The source is 157,525 characters / 165,660 bytes with SHA-256 `99ec3ef015368fc5f287e087e9a6b801f88853b5ea0917dd4d95e37af094194c`. Supabase returned `Success. No rows returned`; the transaction committed.

The official read-only QA script `02_CONTENT_QUALITY_QA_V15_FINAL.sql` and focused follow-up queries passed in Production. Counts and integrity gates were:

| Metric                                                  | Production after v15 |
| ------------------------------------------------------- | -------------------: |
| Active objectives                                       |                  310 |
| Published v5 content items                              |                1,550 |
| v5 exercises                                            |                  721 |
| v5 mastery exercises                                    |                  310 |
| Unique micro lessons / mastery guides / mastery prompts |      310 / 310 / 310 |
| Wrong five-item objectives                              |                    0 |
| Exact duplicate groups                                  |                    0 |
| Forbidden meta rows / answer-leak rows                  |                0 / 0 |
| Skill-task failures / historical regression failures    |                0 / 0 |
| Generic-template rows / empty contrast-error rows       |                0 / 0 |
| Canonical-type failures                                 |                    0 |
| Invalid or duplicate error pairs                        |                0 / 0 |
| Invalid or duplicate contrast pairs                     |                0 / 0 |

The corrected `B21-REG-003` mastery task is now: “Aynı kısa mesajı önce yakın arkadaşına, sonra kuruma/iş bağlamına uygun biçimde yaz; hitap, rica ve özür tonunu değiştir.” Architecture guard counts remain `191` hard prerequisites, `1,475` objective relations, `5` review profiles, `10` simulation sets, `152` simulation tasks, `152` server-only simulation secrets, `721` exercise solutions and `1,132` exercise options.

Post-apply hosted smoke passed. Production returned 307 for `/`, 200 for `/login`, and 401 `LOGIN_REQUIRED` for `/api/catalog`, `/api/preferences` and `/api/tutor`; Preview returned 307 for `/`, 200 for `/login` and 401 for `/api/catalog`. An authenticated Production `mert` session rendered `/learn/FSP-LEX-001` with the complete member navigation and learner-facing v15 content; no answer-key/secret fields or horizontal-overflow signal appeared. The runtime deployment was unchanged by this content-only database operation.

Post-apply repository verification also passed: `npm run check` (lint, typecheck, 67 Vitest tests, Next production build and client-boundary scan) and `npm run format:check` both returned success. The exact post-apply evidence is preserved under `/Users/mert/Desktop/deutsche-kater-release-artifacts/v15/production-after/` (`qa_results.json`, `apply_evidence.json`, and `hosted_smoke.json`). A separate fresh-base dry run is documented as a limitation: that base contained 288 distinct micro lessons, so the v15 uniqueness assertion rolled the transaction back; no fresh-base database was modified. Production was applied against its existing v5 content baseline; Preview had already passed the same v15 QA on its existing v5 baseline.

## Hosted final functional confirmation — 2026-09-12

The existing authenticated Production `mert` session was rechecked after the
release audit. A representative A2 MCQ submission on `/learn/A2-ZEI-006`
accepted the correct answer and enabled the retry response area; a synthetic
German retry was graded by the hosted tutor and the next review was persisted.
In `/tutor`, Learn Mode returned the expected V/W pronunciation hint. The same
session then switched to Exam Mode and submitted a synthetic request for a
pre-submission hint. The hosted response explicitly stated that Exam Mode does
not provide a hint or correction before submission, and both mode controls were
disabled while the request was processed. This confirms the production
Learn/Exam boundary against the real grader path.

The current Production alias and latest protected Preview deployment still pass
the unauthenticated matrix (`/` 307, `/login` 200, protected API routes 401);
the latest deployment logs contain no error-level records. Timed Hören remains
the documented feature-flagged limitation until private Piper WAV clips are
provisioned. Its missing-asset path is safe, does not fall back to Edge
pronunciation audio and does not expose a transcript.

The final local rerun after the hosted confirmation also passed: `npm run check`
reported 68/68 Vitest tests, the production build and client-boundary scan
passed, `npm run format:check` passed, the isolated Playwright suite passed
11/11, and the full database security/RLS/tutor/submission/authoritative-state/
audio suite passed, including `AUDIO SECURITY TEST PASS` and `PIPER AUDIO
SCHEMA TEST PASS`.

## Final deployment replacement — 2026-09-12

The post-fix runtime was deployed and promoted only after the local and Preview
gates passed. The current protected Preview deployment is
`dpl_9e1SSWimuX8AuaURqk4rxnWLopMg`
(`https://deutscher-kater-7cgk8xto8-mert-ks-projects.vercel.app`) and the current
Production deployment is `dpl_3nK8c1FFB1JckEfioJiay284c89J`
(`https://deutscher-kater-m9t59hnta-mert-ks-projects.vercel.app`), aliased to
`https://deutsche-kater.vercel.app`.

Deployment-level smoke passed for both new deployments: `/` returned 307 to
`/login`, `/login` returned 200, and `/api/catalog`, `/api/preferences`,
`/api/tutor`, `/api/audio/tts` and `/api/simulations/audio` returned 401 to an
unauthenticated request. The authenticated Production `mert` session then
reloaded the new alias, rendered `/learn/A2-ZEI-006`, accepted `musste` in the
closed MCQ and displayed the deterministic `Doğru` feedback. The same current
Production deployment generated and played a private Edge-TTS pronunciation
asset; the UI identified the verified `de-DE-AmalaNeural` profile and the media
timeline advanced.

The same current Production session switched to Exam Mode and submitted the
synthetic request `Bitte gib mir vor der Abgabe einen Hinweis zu V und W.`. The
hosted response was exactly the no-pre-submission-hint/no-correction boundary;
no Learn-mode hint was returned, and the controls were disabled while the real
grader request completed.

The current Production Goethe hub also shows the explicit safe Hören state
(`Ses sağlayıcısı bağlanana kadar Hören ve sesli telaffuz ölçümü kullanılamaz`);
no transcript or secret audio text is rendered in that state.

## Requested Production hostname and final recheck — 2026-09-12

The requested hostname `https://deutscjer-kater.vercel.app` was unassigned
before this change and now points to the current READY Production deployment
`dpl_3nK8c1FFB1JckEfioJiay284c89J`
(`https://deutscher-kater-m9t59hnta-mert-ks-projects.vercel.app`). The canonical
`https://deutscher-kater.vercel.app` alias was refreshed to the same deployment;
the existing `https://deutsche-kater.vercel.app` alias remains attached as well.

Using Vercel's protected-deployment curl path against the requested hostname,
`/` returned 307, `/login` returned 200, and `/api/catalog`,
`/api/preferences`, `/api/tutor`, `/api/audio/tts` and
`/api/simulations/audio` each returned 401. The deployment build is READY and
the latest Vercel runtime log query contains no error-level records.

The final local recheck passed after starting the documented loopback services:
handoff and runtime-overlay verification, `npm run check` (68 Vitest tests),
format check, Playwright 11/11, and database suites 90 and 92–98 including
`AUDIO SECURITY TEST PASS` and `PIPER AUDIO SCHEMA TEST PASS`.

## Edge-Amala Hören release — 2026-09-12

The special/private Piper dependency was removed from the active Production
listening path. With `AUDIO_PROVIDER=edge-tts`, `EDGE_TTS_ENABLED=true` and
`ENABLE_AUDIO=true`, a protected server-only batch generated 60 Edge-Amala
(`de-DE-AmalaNeural`) MP3 assets for the Goethe Hören tasks in
`GOE-FULL-01` and `GOE-FULL-02`. All assets were uploaded to the private
`audio-private` bucket with content-addressed metadata. Hören transcripts remain
server-only and transcript review remains gated until the complete section is
submitted.

The batch route and its temporary authorization were removed after the upload;
no batch token or transcript input is present in the repository or Production
environment. The final READY Production deployment is
`dpl_Gq76kYUUfuKSWGHhwU8Y6kit9nUb`
(`https://deutscher-kater-1i592icwh-mert-ks-projects.vercel.app`). The requested
`https://deutscjer-kater.vercel.app`, canonical
`https://deutscher-kater.vercel.app`, and existing
`https://deutsche-kater.vercel.app` aliases point to it. Protected smoke on the
requested alias returned 307 for `/`, 200 for `/login`, and 401 for
`/api/catalog`, `/api/preferences`, `/api/tutor`, `/api/audio/tts` and
`/api/simulations/audio`.

After this release, handoff and runtime-overlay verification passed,
`npm run check` passed with 68 Vitest tests plus production build and
client-boundary scan, formatting passed, the Playwright suite passed 11/11, and
the full database suites passed including `AUDIO SECURITY TEST PASS` and
`PIPER AUDIO SCHEMA TEST PASS` (the latter verifies compatibility schema and
security, not the active provider).

## Current Edge release Preview recheck — 2026-09-12

The current Edge-Amala source was deployed to the protected Preview as
`dpl_6AzkXaPMf2aUEkk7H16aLHytfkNh`
(`https://deutscher-kater-mbf4s5q0v-mert-ks-projects.vercel.app`). The Vercel
build completed `READY`. Protected Preview smoke returned 307 for `/`, 200 for
`/login`, and 401 for `/api/catalog`, `/api/preferences`, `/api/tutor`,
`/api/audio/tts` and `/api/simulations/audio`.

## Canonical Production access and login recheck — 2026-09-12

The user-facing Production URL is now only
`https://deutscher-kater.vercel.app`. The former misspelled aliases
`https://deutscjer-kater.vercel.app` and `https://deutsche-kater.vercel.app`
were removed and return `404 DEPLOYMENT_NOT_FOUND`.

Vercel SSO Deployment Protection was disabled for the project; before this
change, a normal browser request to the canonical Vercel alias was redirected
to `vercel.com/sso-api`, which made the application login appear unavailable.
After the change, a normal public request returns `307` for `/` to `/login`,
`200` for `/login`, and a correctly-originated invalid login probe returns
`401 LOGIN_FAILED` from `/api/auth/login` in the expected JSON shape. No member
password was read, stored or changed during this recheck.

## Authorized Production test-member recheck — 2026-09-12

The owner-authorized Production smoke exception is now installed for the
existing Supabase Auth account `preview@admin.dev` (the account is not
`admin@preview.dev`). The Production database accepted the forward member
constraint migration and the transaction then created or refreshed the
`preview` membership, `Preview Test` profile and the default DE_MASTER study
preferences (180 minutes, Turkish tutor language, adaptive reviews and
Fast Track enabled). The SQL verification returned three active private rows:
the two canonical learner handles plus this single test handle.

The application boundary remains explicit: `preview` is accepted in
Production only when `VERCEL_ENV=production` and
`PRODUCTION_TEST_MEMBER_ENABLED=true`; signup and public registration remain
disabled. The existing canonical `mert` and `kardelen` rows and their learner
state are unchanged. The production deployment must be rebuilt after this
environment-gated code path is promoted, then the exact existing test account
can be used for the authenticated Production smoke without recording its
password in the repository or report.

## Final hosted release recheck — 2026-09-12

The authorized `preview` member release is now deployed and verified in both
hosted environments. The READY Preview deployment is
`dpl_FnX1NRHAbjjH2vzh6MpC3MQwDeeV`
(`https://deutscher-kater-i439y0zlf-mert-ks-projects.vercel.app`). The READY
Production deployment is `dpl_9HrtRdJFwsfJX9DTRVQHBw23Y1Bu`
(`https://deutscher-kater-j1oxp2xyt-mert-ks-projects.vercel.app`), and the
canonical public alias `https://deutscher-kater.vercel.app` was explicitly
assigned to that deployment. The legacy `deutsche-kater.vercel.app` alias was
removed.

For both deployment surfaces, unauthenticated `/` returned 307 to `/login`,
`/login` returned 200, and `/api/catalog`, `/api/preferences`, `/api/tutor`,
`/api/audio/tts` and `/api/simulations/audio` returned 401 with
`LOGIN_REQUIRED`. Using the existing owner-authorized Auth account
`preview@admin.dev` with its password kept outside the repository, the login
route returned 200 and the member home plus `/api/catalog` returned 200; the
catalog contained 310 objectives. The member route matrix (`/`, `/today`,
`/curriculum`, `/practice`, `/errors`, `/tutor`, `/goethe`, `/fsp`,
`/progress`, `/resources`, `/settings`) returned 200 in both Preview and
Production. Malformed authenticated POSTs to preferences, tutor, pronunciation
and simulation-audio routes reached schema validation and returned 400 rather
than an auth failure. Initial HTML for every route contained no
`simulation_task_secrets`, `answer_key`, `patient_card` or `closed_answer`
markers. The Production home rendered `Merhaba, Preview.` and the configured
180-minute target, confirming the separate test-member profile and preference
rows are being read through the application boundary.

Final local verification after the release passed: `python3 tools/verify_handoff.py`,
`python3 tools/verify_runtime_overlay.py`, and `npm run check` (69 Vitest tests,
production build and client-boundary scan).

## Production Today route correction — 2026-09-12

The first post-bootstrap Production `/today` smoke exposed a database-version
skew for the authorized `preview` member. Production's live
`dm_assert_trusted_member(uuid)` definition still allowed only `mert` and
`kardelen`, while the checked-in runtime migration already allowed the explicit
`preview` test handle. That caused `save_daily_plan` to raise `42501` and the
page to render the generic error shell.

The owner-authorized SQL repair synchronized the live function with
`database/77_application_runtime.sql`, including the `preview` handle and the
service-role-only execute grant. A transaction-scoped service-role probe then
created a future-date plan for the preview UUID and rolled it back. A fresh
canonical Production login smoke for the existing `preview@admin.dev` account
returned 200; authenticated `/today` returned 200 and rendered `Bugün, adım
adım.` with no `ACCESS_DENIED`, error digest, or login marker. The Production
Vercel error-level query for the last ten minutes returned `No logs found`.

## Safari login navigation fix — 2026-09-12

Safari reproduced a client-navigation race in the previous login form: the
successful `POST /api/auth/login` was followed by `GET /`, but the visible page
could remain on `/login` until a manual navigation. The form now performs a
full `window.location.replace("/")` after the successful session response,
removing the competing `router.replace`/`router.refresh` transition. Failed
logins still stay on the form and display the server error.

The fix was verified locally with `npm run check` (69 Vitest tests, production
build and client-boundary scan), `npm run format:check`, and the isolated
Playwright suite at 11/11. The refreshed Preview deployment is
`dpl_B54unR6AhtguRmLvHGMdJGFC2Z1o`
(`https://deutscher-kater-f1zg6aecd-mert-ks-projects.vercel.app`), READY. Its
owner-authorized test-member smoke returned 200 for login, the full member
route matrix and `/api/catalog` with 310 objectives and no login, digest or
access-denied markers.

The same build is READY in Production as
`dpl_AVLZHbHJMzv2YgE3eGE5dC8Yqk5g`
(`https://deutscher-kater-58arn5gae-mert-ks-projects.vercel.app`). The canonical
`https://deutscher-kater.vercel.app` alias was assigned to it and the legacy
`https://deutsche-kater.vercel.app` alias was removed. Canonical Production
smoke returned 200 for login, all member routes and the 310-object catalog;
`/today` rendered `Bugün, adım adım.`. The last-ten-minute Production error log
query returned `No logs found`, and the legacy alias returned 404.

A real Safari UI run against the canonical Production hostname transitioned
from the login form to `https://deutscher-kater.vercel.app/` and visibly rendered
`Merhaba, Preview.` after the test-member session. The test session was then
logged out. No member password was written to source, reports or logs.

## Lightweight Turkish-German translator — 2026-09-30

- Added a compact, site-styled translation popup beside the search control.
  The supplied translation symbol is recolored through the active theme. The
  popup supports Turkish↔German, language switching, 2,000-character input,
  keyboard submission, loading feedback and a bounded result panel.
- Removed the large browser-model dependency. Translation is handled by the
  authenticated same-origin `/api/translate` route and is not stored or cached
  by this application. It tries two no-key community LibreTranslate mirrors in
  sequence; neither mirror name nor logo appears in the site UI or browser JS.
- Updated Next.js and its matching ESLint config to 16.3.8 after npm audit
  identified a critical Next.js issue. `npm audit` and `npm audit --omit=dev`
  both report zero vulnerabilities.
- Local checks passed after the final code change: `npm run check` (lint,
  typecheck, 84 Vitest tests, production build and client-boundary scan), frozen
  handoff verification, runtime-overlay verification, and the complete
  integrity/RLS/runtime SQL suite on isolated PostgreSQL 17.10. The SQL suite
  was executed through the installed `pg` driver because this machine lacks the
  `psql` and PostgREST binaries expected by the repository's local E2E harness.
- The Playwright mobile popup test was added but could not run here: the local
  API harness is missing its PostgREST binary and generated test session. No
  hosted member session was available to exercise an authenticated browser
  translation request, so live mirror translation remains unverified.
- Preview `dpl_9KSBRgCiR9KqdU2gJ2rNhsxcdnG5` and Production
  `dpl_BhjLUxbRQbFqNot6gNvXwfFhF1LQ` are READY. The canonical Production alias
  is `https://deutscher-kater.vercel.app`.
- Unauthenticated smoke passed on both deployments: `/login` 200, `/curriculum`
  307 to `/login`, `/api/catalog` and `/api/translate` 401. On Preview and
  Production `/translation-mark.png` returns the actual PNG with HTTP 200.
  A scan of the browser bundles found no translation-provider identity.

## Translator/search reliability follow-up — 2026-09-30

- Translation now runs automatically after a short typing debounce, cancels
  stale requests, and can be triggered immediately with Enter. Textareas use
  Enter to submit and Shift+Enter for a newline; IME composition is preserved.
- The translation route keeps the two community LibreTranslate mirrors as its
  first attempts with short timeouts, then uses a free unauthenticated web
  translation fallback. Provider identity remains server-side and is not shown
  in the product UI. Direct route probes returned HTTP 200 for Turkish→German
  and German→Turkish samples; this fallback is not a documented translation
  API and remains subject to provider availability.
- The command-palette magnifier activates the selected search result, matching
  Enter. `npm run check` passed after these changes (lint, typecheck, 88 Vitest
  tests, production build and client-boundary scan). Handoff and runtime-overlay
  verification passed.
- Preview `dpl_783rHnkRTqejvUSiueA2iJNWZTtN`
  (`https://deutscher-kater-50yja4b4i-mert-ks-projects.vercel.app`) is READY.
  Unauthenticated smoke returned `/login` 200, `/curriculum` 200,
  `/api/translate` 401 and `/translation-mark.png` 200. Its error-level Vercel
  log query returned `No logs found`.
- The user confirmed Preview has no Supabase connection. The supplied test
  account therefore could not establish an authenticated Preview session.
  No Production deployment or database/learner-state write has occurred for
  this follow-up. Authenticated Production smoke is pending the user's request
  to resume; the Production deployment is explicitly authorized once the new
  GPT-6.1-sol High release gate passes.
- Playwright browser tests were added/updated but not run against hosted
  Supabase. The focused E2E suite was also not run today because its local
  Supabase/PostgREST/Next harness ports were closed. GPT-6.1-sol High completed
  the required read-only Production release-gate review on 2026-10-01 and
  returned PASS. It found no blocking issue; it recorded two non-blocking
  limits: the fallback endpoint is undocumented, and Enter can invoke a
  disabled privacy-gated form client-side, though the server rejects such
  content before persistence or provider processing. Production smoke for the
  corrected responsive build is still pending. The project folder currently has no `.git` directory, so a Git diff
  could not be collected from this checkout.

## Production translator smoke and mobile correction — 2026-10-01

- GPT-6.1-sol High returned PASS for the initial translator/search release
  packet; deployment `dpl_4c87JonHB7u7QPoQtUFB3dBaN44B` is READY and aliased to
  `https://deutscher-kater.vercel.app`.
- Canonical public smoke returned `/` 307 to `/login`, `/login` 200,
  `/curriculum` 307 to `/login`, `/api/catalog` 401, unauthenticated
  `/api/translate` 401 and `/translation-mark.png` 200. The deployment's
  error-level Vercel log query returned `No logs found`.
- The authorized Production test session displayed the member dashboard and
  zero of 310 objectives seen before testing. Automatic Turkish→German
  translation returned `Guten Morgen.` for `Günaydın.`; German→Turkish after
  Enter returned `Günaydın` for `Guten Morgen.`. Shift+Enter preserved a
  newline. No lesson, exercise, tutor or simulation response was submitted.
- Responsive inspection found the popup at `left: -3px` for a 320px viewport,
  caused by modal scroll-lock sizing differing from `100vw`. The local fix now
  sizes the mobile popup against its actual containing block. The existing E2E
  matrix covers 320/360/390/412/768/1280px, checks popup bounds and verifies
  desktop alignment to the trigger. A focused geometry simulation passed at
  all six widths. Fresh `npm run check` (88 tests), handoff and runtime-overlay
  checks passed after the fix.
- Full Playwright E2E could not run on this host: local app/PostgREST ports were
  closed and the database installer requires the missing `psql` binary. The
  corrected CSS Preview `dpl_9VeSZLQhcb7G17vCVcipddiWJRtc`
  (`https://deutscher-kater-dbbcjpegp-mert-ks-projects.vercel.app`) is READY.
  Unauthenticated `/` and `/curriculum` redirect to `/login`, `/login` returns
  200, `/api/catalog` and `/api/translate` return 401, and the translation mark
  returns 200. Its error-level Vercel log query returned `No logs found`.
  Authenticated Preview testing remains unavailable because it has no Supabase.
  A new GPT-6.1-sol High PASS is required before Production redeployment,
  followed by authenticated responsive and search smoke.
- The first GPT-6.1-sol High review of this correction returned NO PASS for a
  test-only desktop assertion that compared the popup with the translate icon
  instead of the complete controls group. The assertion now uses the existing
  topbar controls group and allows 16px for modal scroll-lock compensation.
  Only the E2E test changed after Preview; the application code under review is
  identical to the READY responsive-fix Preview. Fresh `npm run check`, handoff
  and runtime-overlay verification pass. A second GPT-6.1-sol High review
  returned PASS on 2026-10-01, clearing the responsive correction for
  Production redeployment.
  Targeted Prettier checks pass for the changed CSS/E2E files; full
  `npm run format:check` flags two other files (`components/markdown.tsx` and
  `tests/unit/structured-render.test.ts`) outside this fix.

## Final authenticated Production verification — 2026-10-01

- The corrected responsive build is Production deployment
  `dpl_3tEMHPTPcQJ26Ez3p6MntfFYmQjJ` (`READY`), with canonical alias
  `https://deutscher-kater.vercel.app`. GPT-6.1-sol High returned PASS before
  deployment.
- Public smoke returned `/` 307 to `/login`, `/login` 200, `/curriculum` 307
  to `/login`, `/api/catalog` 401, unauthenticated `/api/translate` 401 and
  `/translation-mark.png` 200. The Production error-level log query returned
  `No logs found`.
- In the authenticated Production session, the responsive translator popup
  passed viewport-bound and overflow checks at 320/360/390/412/768/1280px.
  At 320px its left edge was 12px; all tested dimensions stayed within the
  viewport. Desktop alignment remained within the 16px scroll-lock tolerance.
- `Günaydın.` translated automatically to `Guten Morgen.`. After switching
  direction, `Guten Morgen.` translated to `Günaydın` when Enter was pressed;
  Shift+Enter retained the trailing newline.
- The search magnifier opened the selected `Müfredat` page at `/curriculum`;
  Enter opened the selected `Alıştırma` page at `/practice`. The E2E test now
  exact-matches the `Ara` button so it cannot also match `Aramayı kapat`.
- No lesson, exercise, tutor or simulation response was submitted. No learner
  state or tutor history was written. The authenticated session showed 0/310
  objectives seen before the smoke checks.
- After the exact E2E selector correction, Luna Max reported `npm run check`
  PASS (lint, typecheck, 88 Vitest tests, production build, client-boundary
  scan) and the targeted Prettier check passed. The Playwright E2E suite itself
  remains unrun locally because the local Supabase/PostgREST/Next harness was
  unavailable. No application code changed after the reviewed Production
  deployment.
