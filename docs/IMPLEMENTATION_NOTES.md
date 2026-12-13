# Implementation notes

The original extracted handoff archive passes `HANDOFF VERIFY PASS`; the working tree passes the separately scoped runtime overlay verifier. The original manifest, verifier and frozen educational content remain untouched. Runtime data will come from Supabase; audit JSON is never imported into the application. See the observed database, application, Preview and hosted smoke gate in [TEST_REPORT](./TEST_REPORT.md).

## Current implementation references

- [Next.js docs](https://nextjs.org/docs): 16.3.4, verified against the npm registry. Next.js 16 is retained. [Authentication](https://nextjs.org/docs/app/guides/authentication) requires authorization in the data access layer and every mutation, beyond Proxy. Node 24 is the deployment target.
- [Supabase SSR](https://supabase.com/docs/guides/auth/server-side/creating-a-client?framework=nextjs): request-scoped cookie clients, `getClaims` in Proxy, server-confirmed identity and private membership at the data boundary. [Publishable key](https://supabase.com/docs/guides/getting-started/tutorials/with-nextjs), [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Postgres connections](https://supabase.com/docs/guides/database/connecting-to-postgres).
- [AI SDK structured output](https://ai-sdk.dev/docs/reference/ai-sdk-core/output), [streaming](https://ai-sdk.dev/docs/reference/ai-sdk-core/stream-text), [Groq adapter](https://ai-sdk.dev/providers/ai-sdk-providers/groq). Package versions are pinned in the lockfile; output is Zod validated.
- [Groq production catalog](https://console.groq.com/docs/models) and [deprecations](https://console.groq.com/docs/deprecations): public/developer Llama 8B/70B models retired 2026-08-16. User-selected environment configuration is `qwen/qwen3.8-27b` for tutor turns and `openai/gpt-oss-120b` for grading. The catalog lists 131,072-token context; actual account access/rate limits require a configured key. No model is silently selected in code.
- [OpenRouter catalog](https://openrouter.ai/openai/gpt-oss-120b), [limits](https://openrouter.ai/docs/api_reference/limits): fallback remains environment configured and subject to account/provider availability.
- [Cloudflare catalog](https://developers.cloudflare.com/workers-ai/models/gpt-oss-120b/) and [limits](https://developers.cloudflare.com/workers-ai/platform/limits/): optional `@cf/openai/gpt-oss-120b` adapter. Account and model support must be verified before enabling.
- [Vercel deployment](https://vercel.com/docs/cli/deploy) and [environment variables](https://vercel.com/docs/cli/env): explicitly target Preview, inspect and smoke-test before Production. Migration inputs do not belong in runtime configuration.

## External exam facts

Reverified 2026-09-10 against [Goethe results](https://www.goethe.de/en/spr/prf/pes/pab2.html), [practice materials](https://www.goethe.de/de/spr/prf/ueb/pb2.html), and [official implementation regulations](https://www.goethe.de/pro/relaunch/prf/sr/Durchfuehrungsbestimmungen_B2.pdf): Lesen 65 min, Hören approximately 40 min, Schreiben 75 min, paired Sprechen approximately 15 min. Official module pass is 60%; Deutsch Master readiness is stable 75–80% over separate timed attempts. The [Bundesärztekammer orientation document](https://www.bundesaerztekammer.de/fileadmin/user_upload/BAEK/Themen/Internationales/Orientierungshilfe_mit_Fachglossar_DE_220302.pdf) gives three approximately 20-minute components, with chamber-specific details. No frozen content replacement is warranted by these facts.

## NameThatUI pattern review

Live Web entries inspected: [Steps](https://namethatui.com/web/steps), [Scrollspy](https://namethatui.com/web/scrollspy), [Card](https://namethatui.com/web/card), [Bento Grid](https://namethatui.com/web/bento-grid), [Progress](https://namethatui.com/web/progress-indicators), [Accordion](https://namethatui.com/web/accordion), [Tabs](https://namethatui.com/web/tabs), [Breadcrumbs](https://namethatui.com/web/breadcrumbs), [Segmented Control](https://namethatui.com/web/toggle-group), [Nav Drawer](https://namethatui.com/web/hamburger-menu), [Command Palette](https://namethatui.com/web/command-palette), [Callout](https://namethatui.com/web/alert-callout-banner), [Skeleton](https://namethatui.com/web/skeleton-spinner), [Toast](https://namethatui.com/web/toast), [Sheet](https://namethatui.com/web/dialog-drawer-sheet), [Combobox](https://namethatui.com/web/combobox), [Badge](https://namethatui.com/web/badge-chip-pill). Native table semantics are used for comparative histories with a narrow-screen disclosure presentation. Learning steps use an ordered sequence; tabs are reserved for peer views.

The requested Next.js/Supabase/Vercel architecture is authoritative. A Sites-specific Cloudflare starter/hosting workflow was not applied because it would replace that explicit architecture.

## Final runtime corrections

The runtime corrections are forward-only and leave the original handoff SQL and educational rows untouched:

1. Compatibility migrations 15, 25 and 56 make the clean install executable, preserve the canonical source alias and add the required `VERB_VALENCY` taxonomy distinction.
2. Migration 76 closes the simulation boundary: `simulation_attempts` correctness/grading columns are not directly selectable by authenticated clients, attempts are unique and run-scoped, deadlines persist, and section/review gates are enforced by secure RPCs.
3. Migrations 79 and 80 add expiring grading leases, recovery of abandoned claims, owner-token fencing for production and simulation commits, replay-safe results, deterministic zero scoring for finished unanswered open tasks and a separate non-empty FSP secret-review gate.
4. The application routes now restore stored production grades/state after reload, strip internal deterministic fields from public grade parsing, and calculate Goethe readiness from completed timed runs on separate days. The clean installer through migration 80 and all six database suites passed; the exact evidence is linked from [TEST_REPORT](./TEST_REPORT.md).

The Next.js Proxy refresh path was reviewed against the current Supabase SSR example on 2026-09-10. It forwards the same mutated `NextRequest` to `NextResponse.next`, so `request.cookies.set` updates the server-render request cookie header; it applies the `setAll` cache headers; and it copies refreshed cookies and cache headers when an auth failure replaces the response with a JSON response or redirect. Focused tests cover both request-cookie forwarding and redirect preservation. Hosted Supabase refresh-token rotation remains unverified until a real project is available; the local harness uses synthetic signed tokens only.

Migration 30 then exposed the same grammis URL under different codes (`OFF_IDS_GRAMMIS` in foundation versus `OFF_GRAMMIS` in frozen v5). Migration 25 changes only that source code to its canonical v5 name, preserving its UUID and references. The URL uniqueness constraint and all lesson/exercise text remain intact.

The seeded error taxonomy contains 33 rows, while the handoff count and integrity assertion require 34. Migration 56 adds `VERB_VALENCY` under `FORM`, a specific distinction required by the correction specification (verb-governed objects/case without a preposition). This is an explicitly documented runtime taxonomy addition, not regenerated curriculum. Existing 33 taxonomy rows and their references are retained.

## Access and deployment observations

Vercel CLI 59.15.1 is authenticated and the linked `deutscher-kater` project has the current READY Preview and Production deployments; their URLs, smoke results and configuration are recorded in [TEST_REPORT](./TEST_REPORT.md). Read-only Supabase dashboard access is verified for the renamed `deutscher-kater` production project. The hosted runtime schema and claim-fencing migrations are present, and the hosted database contains the 310 objectives, 152 simulation tasks and 152 server-only secret rows. The supplied Auth UUIDs were verified and the member bootstrap maps the canonical `mert` and `kardelen` members, with profiles and default study preferences. Supabase runtime variables are configured in Vercel Preview and Production, Auth Site URL/redirect patterns use `https://deutscher-kater.vercel.app/`, and the separately authorized `preview` test member is covered by an explicit environment gate in both hosted environments. The authenticated Preview and Production smoke evidence is complete.

Both selected model IDs were confirmed active through the authenticated Groq catalog. [Qwen 3.8 27B](https://console.groq.com/docs/model/qwen/qwen3.8-27b) is currently labeled Preview by Groq; it is used by explicit user request. Qwen context is 131,042 tokens and maximum output is 16,384. No silent fallback to a different Qwen version is permitted. Runtime inference and deployment results are reported separately in [TEST_REPORT](./TEST_REPORT.md).


## Audio/TTS integration (2026-09-11)

The audio boundary now supports a free Piper path as well as the existing
Azure adapter. Timed Hören can use pre-generated German
`de_DE-thorsten-medium` WAVs uploaded to the private Supabase Storage bucket;
the optional self-hosted local mode can synthesize a cache miss with a pinned
Piper model. Azure remains available for on-demand MP3 synthesis. Assets are
content-addressed by source text, locale, voice and output format, and are
returned only through ten-minute signed URLs. The service-role metadata table
is denied to browser roles. The transcript remains in
`simulation_task_secrets` and is never returned by the audio route.

When server TTS is unavailable, the pronunciation helper falls back to the
browser Web Speech API and labels that device-dependent mode. It is never used
for timed Hören. See [AUDIO_PIPELINE](./AUDIO_PIPELINE.md) for the generator,
upload command, environment configuration and provider tradeoffs.

The repository does not contain a Speech key, Piper model, generated
transcript audio or service credential. Migration 82 must be applied after
migration 81, then the protected Piper manifest must be generated and uploaded
before enabling Hören in Preview or Production.

## Release refresh — 2026-09-11 (historical Piper baseline; superseded by the 2026-09-12 Edge release)

The current release evidence is recorded in [TEST_REPORT](./TEST_REPORT.md).
The frozen handoff and runtime overlay both verify successfully; the isolated
PostgreSQL/PostgREST database suites, 67 unit tests, production build, client
boundary scan, formatting check and all 11 local Playwright tests pass.

The latest Vercel Preview and Production deployments are `READY`. Production
has a complete authenticated member smoke and a one-click Edge pronunciation
smoke. Pronunciation and timed listening intentionally use separate provider
configuration: Edge TTS may create a signed pronunciation asset, while timed
Hören resolves only a verified private Piper asset and keeps its transcript
server-only. Since no Piper clips are uploaded in Production yet, the timed
Hören route reports the safe missing-asset state instead of using Edge as a
fallback.

The Preview authenticated gate is now complete under the owner-authorized
membership exception. The Preview Supabase project has a `preview` test member
with signup disabled, while Vercel gates that handle to `VERCEL_ENV=preview`
and `PREVIEW_TEST_MEMBER_ENABLED=true`. The current Preview session rendered
the full member route matrix and six representative objective pages without
login redirects or secret-field leakage. Production now has the same existing
Auth account mapped to the `preview` test handle, with signup still disabled;
its access is separately gated by `VERCEL_ENV=production` and
`PRODUCTION_TEST_MEMBER_ENABLED=true`. The two canonical learner handles and
their separate state remain unchanged.

The final hosted deployments are Preview `dpl_GRYfgA7mMVs5VQGmdSYCRovCcePP`
and Production `dpl_E9H6ac6kdhSDgv8ZWzpgVGxosxVP`; the alias
`https://deutsche-kater.vercel.app` points to the latter. Timed Hören remains
disabled until verified private Piper clips are uploaded; pronunciation uses
the separate Edge TTS path and keeps transcript material server-only.

## Current audio release correction — 2026-09-12

The previous Piper-only Production limitation has been superseded. Production
now uses `AUDIO_PROVIDER=edge-tts`, `EDGE_TTS_ENABLED=true` and
`ENABLE_AUDIO=true`. A protected operator batch generated and uploaded 60
content-addressed `audio/mpeg` assets for the Goethe Hören tasks in
`GOE-FULL-01` and `GOE-FULL-02` to the private `audio-private` bucket. The
server reads each Hören transcript only through the service-role boundary; the
browser receives a ten-minute signed URL and never receives the transcript or
closed answer key.

`PIPER_AUDIO_ENABLED` and the Piper migrations remain supported for compatible
self-hosted or historical deployments, but they are not the active Production
listening provider. The final Production deployment is
`dpl_Gq76kYUUfuKSWGHhwU8Y6kit9nUb`; the only public Production alias is
`https://deutscher-kater.vercel.app`. The previous misspelled aliases were
removed.

## Canonical Production hostname and public access — 2026-09-12

Production has one user-facing URL: `https://deutscher-kater.vercel.app`.
Vercel SSO Deployment Protection was disabled for this private application so
the public hostname reaches the application login instead of redirecting to
`vercel.com/sso-api`. The old aliases `deutscjer-kater.vercel.app` and
`deutsche-kater.vercel.app` now return `404 DEPLOYMENT_NOT_FOUND`.

A fresh public request returns `307` from `/` to `/login`, `/login` returns
`200`, and a correctly-originated invalid login probe returns the expected
`401 LOGIN_FAILED` JSON response. The login route is therefore reachable; real
member passwords remain outside the repository and were not changed.

## Final hosted release and authorized test member — 2026-09-12

The authorized third-member exception is live and environment-gated in both
hosted environments. Preview is `dpl_FnX1NRHAbjjH2vzh6MpC3MQwDeeV`
(`https://deutscher-kater-i439y0zlf-mert-ks-projects.vercel.app`) and Production
is `dpl_9HrtRdJFwsfJX9DTRVQHBw23Y1Bu`
(`https://deutscher-kater-j1oxp2xyt-mert-ks-projects.vercel.app`), both READY.
The canonical `https://deutscher-kater.vercel.app` alias points to the latter;
the legacy `deutsche-kater.vercel.app` alias was removed.

The existing `preview@admin.dev` Auth account can sign in on both surfaces and
renders the member route matrix plus the 310-object catalog. The database has
the two canonical learner rows and one authorized `preview` row with its
`Preview Test` profile and DE_MASTER defaults; the application accepts that
handle only when the matching environment flag is true. No password is stored
in source, SQL, logs or this note. Unauthenticated routes still redirect or
return `LOGIN_REQUIRED`, and malformed authenticated writes return validation
errors, confirming the member boundary is active rather than bypassed.

## Production database/runtime synchronization — 2026-09-12

The authorized third-member release initially found a live Production schema
skew: `dm_assert_trusted_member(uuid)` still contained only the two canonical
handles even though the checked-in runtime migration included the gated
`preview` handle. `save_daily_plan` therefore rejected the preview member and
made `/today` fail after login. The live function was repaired idempotently in
Supabase SQL Editor with the same `SECURITY DEFINER`, `search_path`, revoke and
service-role grant as `database/77_application_runtime.sql`.

Verification used a transaction-scoped service-role plan writer probe with a
future date and rollback, followed by a fresh canonical Production login
smoke for the existing owner-authorized `preview@admin.dev` account. The
authenticated `/today` page returned 200 and rendered `Bugün, adım adım.`;
no `ACCESS_DENIED`/digest marker appeared, and the Vercel Production
error-level query for the last ten minutes returned no logs. No password was
stored in source, SQL, logs or this note.

## Safari login navigation fix — 2026-09-12

Safari exposed a race in `components/login-form.tsx`: invoking
`router.replace("/")` and `router.refresh()` back-to-back after a successful
login could leave the rendered document on `/login` even though the auth POST
and destination request had succeeded. The login form now uses a single full
`window.location.replace("/")` after the successful response. This keeps the
existing error state and server-side membership gate while making the browser
transition deterministic.

Local verification passed (`npm run check`, 69 Vitest tests plus build and
client-boundary, formatting, and Playwright 11/11). Preview
`dpl_B54unR6AhtguRmLvHGMdJGFC2Z1o` and Production
`dpl_AVLZHbHJMzv2YgE3eGE5dC8Yqk5g` are READY. The canonical
`deutscher-kater.vercel.app` alias points to the new Production deployment;
the legacy `deutsche-kater.vercel.app` alias was removed. Owner-authorized
Preview/Production route smoke passed, including the 310-object catalog,
`/today`, zero recent Production error logs, and a live Safari transition to
`Merhaba, Preview.`. The test session was logged out and its password remains
outside the repository.

## One-time Production promotion request and tutor test-history cleanup — 2026-09-14

The user requested a one-time exception to promote the latest READY Preview
deployment before the weekly Astra limit renews, with the exception recorded for
the later Astra review. The current binding release gate still requires an
Astra XHigh PASS before changing the canonical Production alias, so the request
was recorded as pending and no Production alias switch was performed. The
latest Preview remains `dpl_E1rDxMTvqKYGgg42F5a9x7xwgCs5` at
`https://deutscher-kater-e40wa6r8s-mert-ks-projects.vercel.app`.

The user repeated the instruction to treat this as a one-time exception and to
record the canonical alias change explicitly. That instruction is recorded as
an outstanding request; the alias remains unchanged until the required Astra
PASS is available after the weekly limit renewal.

When the gate is reopened, the Astra review must explicitly check: (1) the
canonical alias resolves to the latest Preview deployment, (2) Chat Mode alone
uses Groq `qwen/qwen3.6-27b` with the 800-token OTPM-safe cap, hidden reasoning,
successful `done` metadata and a persisted assistant row, (3) Learn and Exam
remain unchanged and cannot be reached through Chat replay or context, (4)
Chat/Learn/Exam state, RLS and authoritative progress rules remain isolated,
(5) the mobile Chat Mode scroll/alignment and TTS controls remain intact, and
(6) unauthenticated and authenticated Production smoke plus the post-reset
zero-progress invariants pass without secret or learner-text leakage.

The user-authorized tutor test history was then removed from both the Preview
and Production Supabase projects: `tutor_messages=0` and `tutor_threads=0` in
each project. Content, memberships, profiles, preferences and curriculum data
were not changed.

## Astra PASS and canonical Production promotion — 2026-09-19

After the Preview content-security overlay was repaired and both environments
were rechecked, Astra returned a final **PASS**. The user-requested one-time
promotion was completed: the source was deployed with Production environment
variables as `dpl_FmEewZMhpMrs6AesVLCUJrmgi8HS`, READY at
`https://deutscher-kater-q7gyzabfd-mert-ks-projects.vercel.app`, and aliased to
`https://deutscher-kater.vercel.app`. The earlier pending exception is now
resolved; the canonical alias is no longer waiting.

Post-promotion checks recorded: canonical unauthenticated smoke passed, no
Production error-level logs appeared in the last ten minutes, both Supabase
environments retain the content-security overlay and raw protected-column
denial, and Production learner progress/plan/tutor counts are all zero while
profiles, preferences and memberships remain intact.
