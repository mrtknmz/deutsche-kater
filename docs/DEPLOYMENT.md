# Deutsch Master deployment

This runbook covers the actual scripts in the repository and keeps three kinds of proof separate: handoff integrity, isolated local runtime evidence and hosted release evidence. The hosted schema has two canonical private members and may have one owner-authorized, environment-gated test member; runtime variables are configured in Vercel Preview and Production, and READY Preview and Production deployments exist. Authenticated hosted smoke evidence is still a separate gate because synthetic local tokens cannot authenticate against the hosted Supabase project. Record current outcomes in [TEST_REPORT](./TEST_REPORT.md) and current blockers or deviations in [IMPLEMENTATION_NOTES](./IMPLEMENTATION_NOTES.md).

Observed on 2026-09-11: the original extracted archive passes `python3 tools/verify_handoff.py`; the working runtime tree passes `python3 tools/verify_runtime_overlay.py`. Running the frozen verifier directly in the runtime tree also scans intentional overlay files and installed dependencies, so its in-place reference warnings are not the frozen-archive result. Read-only inspection confirms the hosted `deutscher-kater` schema/runtime migrations and the exact two-member bootstrap. The exact boundary and current local/hosted status are recorded in [TEST_REPORT](./TEST_REPORT.md).

## Prerequisites

- Node 24.x and npm for the application.
- `psql` for the database installer. The local database helper supplies an embedded PostgreSQL server, but `database/install_and_test.sh` still invokes a PostgreSQL client directly.
- A Supabase project with Auth and Postgres for hosted deployment.
- Two canonical Auth users provisioned outside this repository, mapped to the handles `mert` and `kardelen`. A separately authorized `preview` test Auth user is optional and must remain environment-gated.
- A Vercel CLI session linked to the intended project/team, or a securely supplied deployment token.
- At least one configured tutor provider and one configured grader provider if AI flows are part of the smoke test. Audio is optional; current Production enables the private Edge-Amala + Supabase Storage path described in [AUDIO_PIPELINE](./AUDIO_PIPELINE.md).

## Handoff gate

Run the frozen verifier from a fresh extraction of the original handoff, before adding or inspecting runtime overlay files:

```bash
# Run from a fresh extraction of Deutsch_Master_Codex_Handoff_FINAL_v5_2.zip.
cd /path/to/fresh/Deutsch_Master_Codex_Handoff_FINAL_v5_2
python3 tools/verify_handoff.py
```

The required result is `HANDOFF VERIFY PASS`. The verifier checks package-relative references, JSON/PDF/XLSX readability, manifest hashes and secret-scan invariants for the frozen handoff. Do not run this frozen verifier from the extended runtime tree and interpret overlay/dependency reference errors as a failure of the original archive. The final status should include the exact archive result and boundary in [TEST_REPORT](./TEST_REPORT.md).

From the working runtime tree, run the separately scoped overlay verifier:

```bash
python3 tools/verify_runtime_overlay.py
```

It covers the frozen payload plus the intentional runtime overrides and is the runtime-tree integrity check. It does not replace the original archive's `verify_handoff.py` result.

## Isolated local runtime

Install the lockfile exactly:

```bash
npm ci
```

Use four terminals. Keep the first three long-running processes alive until the tests finish.

```bash
# Terminal 1
node tools/local-postgres.mjs

# Terminal 2
node tools/run-env.mjs .env.test.local -- bash database/install_and_test.sh

# Terminal 3
node tools/run-env.mjs .env.test.local -- node tools/local-api-harness.mjs

# Terminal 4
node tools/run-env.mjs .env.test.local .env.e2e.local -- npm run dev -- --port 3100
```

Then run the browser suite from another shell:

```bash
node tools/run-env.mjs .env.test.local .env.e2e.local -- npm run test:e2e
```

The local helper writes loopback-only environment files with mode `0600`, uses synthetic Auth identities and records harness metadata under `artifacts/local-runtime/`. It does not test hosted Supabase Auth, real password login, hosted refresh-token rotation, Vercel functions or hosted storage.

Run the application checks separately:

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run test:security
```

To rerun the database suites after the database is already installed:

```bash
node tools/run-env.mjs .env.test.local -- bash database/run_tests.sh
```

## Hosted database bootstrap

Create the two Auth users in the Supabase dashboard or an approved administrative path. Do not put their passwords in SQL, source, logs or this repository. Set these variables in a protected shell or CI secret context:

```text
SUPABASE_DB_URL
MERT_AUTH_UUID
KARDELEN_AUTH_UUID
```

For an empty or dedicated database, run the canonical installer:

```bash
bash database/install_and_test.sh
```

The installer currently follows this order: schema and curriculum (`00`, `10`), source compatibility (`15`, `25`), content (`20`, `30`), dependency graph (`40`), security and pedagogy (`50`, `55`, `56`, `58`), simulations (`65`), tutor and secure submission RPCs (`70`, `71`, `75`), run security and application workflows (`76`, `77`, `78`, `79`, `80`), audio (`81`, `82`), member bootstrap (`60`) and integrity/RLS/tutor/submission/authoritative-state/application-security/audio tests (`90`, `92`, `93`, `94`, `95`, `96`, `97`, `98`). The shell script is the executable authority if this list changes.

For an existing database, do not use the clean installer against learner data. Back up first, inspect the current state and run the read-only integrity report:

```bash
node tools/run-db-files.mjs database/91_integrity_report.sql
```

Then apply only missing forward migrations and rerun the relevant suites. Store outputs under `artifacts/db-test-results/`; do not paste connection strings or provider credentials into logs.

The SQL-editor bundle `database/Deutsch_Master_Runtime_v5_2_CLEAN_INSTALL.sql` contains the empty-project content/runtime portion through the secure submission layer. It intentionally excludes the member UUID bootstrap and live tests. Use the psql installer for the complete member and release checks.

## Vercel configuration

The Vercel project uses Next.js, `npm ci`, `npm run build` and the `fra1` region from [vercel.json](../vercel.json). Configure only runtime variables in Vercel:

| Variable group                                                     | Vercel scope                         | Notes                                                                                                                                  |
| ------------------------------------------------------------------ | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Preview and Production               | Browser-safe Supabase SSR configuration.                                                                                               |
| `SUPABASE_SERVICE_ROLE_KEY`                                        | Preview and Production, server-only  | Required by trusted grading/state/resource paths that do not use a dedicated authenticated RPC. Never expose it to a Client Component. |
| `GROQ_*`                                                           | Preview and Production as applicable | Primary configured tutor/grader entries. Verify model IDs and account limits at release time.                                          |
| `OPENROUTER_*`, `CLOUDFLARE_*`                                     | Preview and Production as applicable | Optional fallback entries; omit unused providers.                                                                                      |
| `SUPABASE_DB_URL`, `MERT_AUTH_UUID`, `KARDELEN_AUTH_UUID`          | Local migration/CI only by default   | These are bootstrap inputs, not normal Vercel runtime variables.                                                                       |
| `VERCEL_TOKEN`                                                     | Local CI/CLI only                    | Use only when the CLI is not already authenticated; never add it to the application runtime.                                           |
| `AUDIO_PROVIDER`, `AUDIO_STORAGE_BUCKET`, `ENABLE_AUDIO`, `ENABLE_TTS`, `ENABLE_STT` | Preview and Production, server-only | See [AUDIO_PIPELINE](./AUDIO_PIPELINE.md); keep the Storage bucket private. Current Production uses stored Edge-Amala Hören clips and Edge pronunciation. |
| `PIPER_AUDIO_ENABLED`, `PIPER_AUDIO_MODE`, `PIPER_AUDIO_VOICE_DE`, `PIPER_AUDIO_VOICE_TR` | Preview and Production, server-only | Free stored Piper mode uses pre-generated WAV assets; local mode additionally requires protected model paths. |
| `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`, `AZURE_SPEECH_ENDPOINT`, `AZURE_SPEECH_VOICE_DE`, `AZURE_SPEECH_VOICE_TR` | Preview and Production, server-only | Optional Azure on-demand provider; never expose credentials in browser variables. |
| `EDGE_TTS_ENABLED`, `EDGE_TTS_VOICE_DE`, `EDGE_TTS_VOICE_TR`, `EDGE_TTS_RATE`, `EDGE_TTS_PITCH`, `EDGE_TTS_VOLUME`, `EDGE_TTS_TIMEOUT_MS` | Preview and Production, server-only | Optional Edge neural pronunciation provider; no key is stored, and the external service must remain available. |

Set values through Vercel's environment interface or CLI prompts. Do not put secrets in shell history, a deployment URL, a committed `.env` file or a markdown example. Confirm the resulting names with `vercel env ls` without printing values.

## Preview then Production

Link the intended project if necessary, pull the Preview configuration and create a Preview deployment:

```bash
vercel link
vercel pull --environment=preview
vercel deploy
```

After the deployment completes, inspect the build/runtime logs and run the Preview smoke suite against the returned URL. At minimum verify login for both members, non-member denial, Dashboard/Today, curriculum, a locked and an open objective, one MCQ submission, one production submission, tutor Learn/Exam behavior, Goethe/FSP hubs, private resource access, responsive widths and the no-secret initial payload checks. If audio is configured, start a Hören section, obtain one signed clip, verify that the URL expires and verify no transcript appears in the initial payload. If audio is not configured, verify that Hören remains unavailable with `AUDIO_UNAVAILABLE` and that the transcript is not used as a text substitute.

Only after Preview evidence is complete and accepted should Production be deployed:

```bash
vercel deploy --prod
```

Repeat the same smoke checks against the Production URL and inspect the Vercel logs for the deployment. A successful `next build`, a linked `.vercel` directory or a local URL is not a Preview or Production result. Record both URLs, timestamps, test commands, database migration result and any manual follow-up in [TEST_REPORT](./TEST_REPORT.md).

## Release blockers and limitations

- The hosted runtime schema has exactly two active canonical private members; the current Production smoke setup also has the separately authorized `preview` test member behind `PRODUCTION_TEST_MEMBER_ENABLED=true`. The local synthetic Auth harness still cannot substitute for the hosted authenticated smoke proof; use a real member session for that gate.
- The provider chain is environment-configured. A live local AI result does not prove Preview/Production credentials, quotas or model availability.
- Audio is deliberately feature-flagged. Without private stored Edge-Amala assets (or another configured provider) and the private Storage bucket, Hören remains unavailable; do not expose Hören transcripts as a text substitute for audio.
- The patient-identifier detector is conservative and cannot guarantee de-identification; it is a guardrail, not a privacy proof.
- Raw publisher PDFs and server-only answer/transcript/patient-card JSON must remain outside public deployment assets.
