# Deutsch Master architecture

Deutsch Master is a private Next.js App Router application with a Supabase SSR boundary and a Postgres-owned learning engine. The browser renders member-safe projections and submits intent; PostgreSQL and trusted server code own eligibility, mastery, review scheduling, error state, plans and assessment truth.

The educational source is frozen at VERIFIED v5.1. Runtime migrations, secure submission paths, app workflows and claim fencing are v5.2. Current test and deployment claims belong in [TEST_REPORT](./TEST_REPORT.md); implementation changes and unresolved findings belong in [IMPLEMENTATION_NOTES](./IMPLEMENTATION_NOTES.md).

## System map

```mermaid
flowchart LR
  B[Browser UI\nServer Components + Client Components] --> P[Next proxy\nAuth claims, CSP, cookie refresh]
  P --> R[App Router pages and API routes]
  R --> M[Member boundary\nserver Supabase client + membership check]
  M --> D[(Supabase Postgres\nRLS + SECURITY DEFINER RPCs)]
  R --> E[Deterministic learning engine\neligibility, planner, mastery, SRS]
  R --> T[Tutor and grader adapters\nVercel AI SDK]
  T --> D
  D --> R
```

`proxy.ts` checks authenticated claims, refreshes Supabase cookies and adds the CSP and private-cache headers. It is only the first gate. Server pages and route handlers call `getMember()` or `requirePageMember()`, confirm the active `mert`/`kardelen` membership row and then query through a request-scoped Supabase client. Data-layer authorization remains required even when a request reaches a protected route.

## Runtime layers

| Layer            | Responsibility                                                                                                           | Representative files                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| UI               | Responsive member experience, Core Review/Deep Practice, Learn/Exam controls, simulation timers and accessible feedback. | `app/(app)`, `components/`                          |
| Request boundary | Origin and JSON validation, auth/membership checks, rate limits, no-store responses and error redaction.                 | `proxy.ts`, `lib/auth/member.ts`, `lib/validation/` |
| Data access      | Typed member-scoped queries and trusted write adapters.                                                                  | `lib/db/queries.ts`, `lib/db/actions.ts`            |
| Learning engine  | Pure deterministic planning, eligibility, mastery, review scheduling and readiness calculations.                         | `lib/learning-engine/`                              |
| AI adapters      | Environment-configured provider chains, streaming tutor turns and Zod-validated grading.                                 | `lib/ai/`, `lib/audio/`                             |
| Database runtime | Curriculum, content, relationships, RLS, secure submission/review RPCs and authoritative state.                          | `database/*.sql`                                    |

Server-only modules use the `server-only` marker. `lib/supabase/admin.ts`, database action/query modules and AI provider/grader modules are never imported by Client Components. Browser code receives a publishable Supabase key only.

## Source of truth and data ownership

| Data                               | Source of truth                                                                            | Browser exposure                                                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Curriculum and lesson content      | Frozen materials plus the migrated Postgres content tables.                                | Member-safe bundles and published content only. Audit JSON is not imported by the app.                                                 |
| Eligibility and progress           | Postgres RPCs and user-owned state tables.                                                 | Current member's read projection; mutations go through secure RPCs or trusted server code.                                             |
| Review schedules and daily plans   | Seeded review profiles plus deterministic engine and persisted plan rows.                  | Current member's due work and plan.                                                                                                    |
| MCQ keys and closed-item solutions | `exercise_solutions` / `exercise_option_keys`, server-only grants.                         | Never included in initial payloads or ordinary client reads.                                                                           |
| Goethe/FSP secrets                 | `simulation_task_secrets`, server-only grants, gated review RPCs.                          | Prompt/options and permitted metadata first; answer, transcript, patient-card and model-opening material only after the relevant gate. |
| Tutor memory                       | `tutor_threads` and `tutor_messages` in Postgres, scoped by `user_id`.                     | Current member's compact recent tail only.                                                                                             |
| Verified reference PDF             | Member-guarded resource route serving the verified v5.1 PDF in the current implementation. | Private, no-store response after membership check. A private Storage bucket with signed URLs is the preferred hosted evolution.        |

The frozen counts are 310 objectives (52 A1, 58 A2, 72 B1, 64 B2.1, 36 Goethe and 28 FSP), 411 objective-tagged MCQs, 310 mastery exercises, 5 review profiles with 25 steps, 2 assessment systems, 7 sections, 10 simulation sets, 152 structured tasks and 152 server-only secret rows. The installer and integrity tests are authoritative if a document and a live database disagree.

## Learning flow

Every objective is exposed at least once. A strong early objective gets a concise Core Review with a valid check; a weak, failed or high-error result opens Deep Practice, error-bank work and a nearer review. A visible objective can be `OPEN`, `OPEN_WITH_REVIEW`, `LOCKED` or `MASTERED`.

The database owns the hard-block decision. Only `objective_prerequisites` with HARD semantics can lock a never-unlocked objective. SEQUENCING only changes recommendation order; REINFORCES contributes spiral exposure. `first_unlocked_at` and `first_mastered_at` are historical facts. A previously unlocked objective remains available as `OPEN_WITH_REVIEW` after decay.

The daily planner orders due reviews, unresolved high-impact errors, eligible Core Review work, production/transfer and relevant timed assessment work. It does not invent filler to reach 180 minutes. Mastery updates are deterministic: recognition and production have different weights, high-confidence wrong answers raise error priority, and structured grader scores are translated by `lib/learning-engine/mastery.ts` rather than copied from model prose.

## Assessment flow

The simulation runtime has two Goethe full sets and eight synthetic FSP cases. A section run has a server-persisted deadline. The browser receives member-readable task payloads and records responses through run-scoped RPCs.

Closed Goethe choices are blind at submission. The server records the choice, but per-item correctness and rationale remain hidden until the required section review. Hören transcript review requires the whole Hören section to be submitted. Open Goethe/FSP responses are captured through the secure open-response path. After a section is finished, a validated grader may evaluate an answered open task. A skipped open task is persisted as a deterministic zero for completed-section scoring, but it does not satisfy the FSP patient-card/model review gate.

The Goethe hub shows official module pass at 60% and Deutsch Master readiness separately. The FSP hub labels all work synthetic/anonymized and uses `GENERIC_BAEK` as a practice profile; regional chamber details remain future overlays.

## Tutor flow

`/tutor` builds a proactive context from the current member's due reviews, unresolved errors, recommended next objectives, eligibility, current bundle and a short recent thread tail. Learn Mode streams a provider response with scaffolding. Exam Mode uses a fixed policy response that refuses pre-submission hints and directs the learner to a timed assessment. The model cannot unlock a topic, grade a closed item, set mastery or alter the plan.

The fast tutor chain and stronger grader chain are separate. Each chain is assembled from configured Groq, OpenRouter and optional Cloudflare entries. Tutor messages are persisted with a compact summary. Grading uses low temperature, timeout/retry, strict Zod output and an error-taxonomy check. The trusted commit records provider/model metadata and uses an expiring claim plus claim token so a stale provider response cannot overwrite a newer attempt.

## Deployment topology

Local proof is:

`embedded PostgreSQL → PostgREST → synthetic Auth harness → Next.js → Playwright`

Hosted production is:

`Supabase Auth/Postgres/RLS + private resources → Vercel Next.js runtime → configured AI providers`

These topologies share the application and SQL but not the authentication implementation. The local harness deliberately does not emulate hosted GoTrue, refresh-token rotation or a real Supabase project. A local green suite must therefore be reported separately from Preview and Production smoke tests.

`next.config.ts` excludes database, test, artifact and raw material trees from normal tracing, then explicitly includes the verified master PDF for the protected resource route. Original publisher PDFs and server-only secret JSON must not be uploaded or made public.
