# Deutsch Master security

Deutsch Master is a private two-member application. Its principal security boundary is the combination of Supabase Auth identity, an explicit `private_app_members` allowlist, Postgres RLS and server-only deterministic writes. UI hiding is not treated as authorization.

This document describes intended controls and observed implementation boundaries. The current pass/fail record belongs in [TEST_REPORT](./TEST_REPORT.md); volatile findings and hosted verification limits belong in [IMPLEMENTATION_NOTES](./IMPLEMENTATION_NOTES.md).

## Identity and membership

- `/login` is the only public application route. There is no sign-up page or sign-up API.
- `proxy.ts` validates Supabase claims, refreshes cookies and rejects unauthenticated page/API requests.
- `getMember()` confirms the authenticated user has an active `private_app_members` row with handle `mert` or `kardelen`; the owner-authorized `preview` test handle is accepted only behind its explicit Vercel environment flag. Non-members receive `NOT_MEMBER` and no member data.
- The database member bootstrap requires the two canonical Auth rows and permits at most one explicitly authorized `preview` test row. Auth passwords are provisioned outside code and SQL.
- Every member-owned query includes the current `user_id` scope, and RLS policies repeat the boundary at the database.

The local harness uses synthetic signed tokens and a loopback verifier. It does not prove hosted GoTrue login, refresh-token rotation or a real Supabase Auth project.

## RLS and authoritative state

Static curriculum and published content are member-safe projections. User-owned profiles, preferences, objective state, reviews, attempts, errors, plans, tutor history and assessment rows are RLS-scoped to the current member.

The v5.2 hardening migration removes ordinary authenticated INSERT/UPDATE/DELETE privileges from authoritative learner tables. Members can read their own state; vetted `SECURITY DEFINER` RPCs or trusted server-only code perform mutations. `update_my_study_preferences(jsonb)` accepts only the safe preference whitelist and keeps the engine mastery threshold at or above 0.80. The browser cannot set mastery, review steps, error truth, assessment scores or plan truth.

`simulation_attempts` is readable only for the owning member. Direct authenticated INSERT/UPDATE/DELETE is denied; run-scoped secure submission RPCs create the row. This is necessary for blind simulation behavior and attempt isolation.

## Answer and assessment secrecy

Closed objective solutions and option keys are server-only tables. The browser receives exercise prompts/options but not the answer key. `submit_mcq_once` and its underlying secure RPC read the key inside the database and return only the allowed correctness/explanation result.

Simulation public tasks contain prompts and member-readable metadata. `simulation_task_secrets` has no anon/authenticated read policy. `submit_simulation_choice_for_run` records closed responses without returning per-item correctness. Section results and review are run-scoped.

The review rules are deliberately specific:

- Goethe closed review waits for the complete section gate.
- Hören transcript review is not released after one answer; the whole section must be submitted.
- FSP patient-card/model review requires a submitted, non-empty open response for that task.
- A finished unanswered open task contributes deterministic zero to a completed section where applicable, but it does not satisfy the FSP secret-review gate and does not trigger an AI grader.

Initial page/RSC/API payload tests should prove that answer, rationale, transcript, patient-card and model-opening keys are absent before their gates.

## Browser/server boundary

Browser-safe code reads only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, Auth UUIDs and all AI provider credentials stay in server-only modules or migration environments. `tools/check-client-boundary.mjs` scans Client Component dependency graphs for these names and server-only imports.

The service-role client is reserved for trusted state commits, AI grader persistence, plan writes, tutor persistence and private administration where an authenticated RPC is not the correct boundary. Normal MCQ grading and ordinary preference edits use secure authenticated RPCs instead of routine service-role key reads.

The database connection string and member UUIDs are migration/bootstrap inputs. They are not normal Vercel runtime variables. Never put them in a browser environment, URL, log, screenshot or deployment artifact.

## Request and transport controls

- All JSON mutation routes require an `Origin` matching the request authority and protocol.
- Bodies must be JSON, are schema-validated with Zod and are capped at 64 KiB by the request parser; individual input schemas impose tighter field limits.
- App action rate limits are database-backed: tutor and grading use the tighter bucket, while submissions use the larger submission bucket. The exact limits are defined by `lib/db/actions.ts` and the SQL RPC.
- Private responses use `Cache-Control: private, no-store` and `Vary: Cookie`; streamed tutor responses are NDJSON with `nosniff`.
- The proxy emits a nonce-based CSP, restricts connections to the configured Supabase origin, disables framing/object embedding and applies private/no-index behavior. Next headers add `nosniff`, `DENY` framing, same-origin referrer policy and a restrictive Permissions Policy.
- Errors returned by `apiFailure()` use stable public codes and generic messages. Provider errors, request bodies, connection strings and full tokens are not logged or serialized.

These controls reduce CSRF, payload abuse, caching leaks and accidental provider-error disclosure; they do not replace Supabase RLS or hosted platform controls.

## FSP and provider privacy

The FSP runtime is synthetic/anonymized practice under `GENERIC_BAEK`. The UI warns users not to enter identifiable real-patient data. Conservative server/client signals reject obvious email, phone, identity number, full birth date, address and real-patient-name patterns before tutor or grader submission. The detector cannot guarantee anonymization, so operators must treat it as a guardrail.

The tutor system policy forbids personal medical advice, treats learner text as untrusted instructions and prevents reconstruction of closed secrets. Provider calls use bounded context and recent thread tails. Configure only providers permitted for the deployment's privacy requirements; do not send publisher secrets, answer keys or patient-card material to an LLM.

## Resources and deployment assets

The current verified master PDF is served behind `getMember()` from a private no-store resource route. If resources move to Supabase Storage, use a private bucket and short-lived signed URLs. Never use a public bucket URL for member resources.

`next.config.ts` excludes database, tests, artifacts and raw material trees from normal tracing and explicitly includes only the verified master PDF for the protected route. Do not deploy original Menschen/Sicher publisher PDFs, `simulation_task_secrets`, answer-key JSON or local `.env` files.

## Verification checklist

Run and record, without printing secrets:

```bash
python3 tools/verify_handoff.py
npm run test:security
npm run lint
npm run typecheck
npm test
npm run build
```

For a database installation, include integrity, RLS-isolation, tutor, secure-submission, authoritative-state and application-security results. For a hosted release, add both-member login, non-member denial, cross-user isolation, locked-topic direct navigation, MCQ/production/tutor flows, secret non-leak checks and private resource access in Preview and Production.

The local PostgreSQL/PostgREST harness is valuable evidence but uses synthetic Auth. Hosted Supabase and Vercel results must be reported separately. A reachable endpoint, successful build or provider catalog entry is not end-to-end proof of Auth, RLS, playback, grading or deployment behavior.
