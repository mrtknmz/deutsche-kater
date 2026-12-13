# AI tutor runtime

The tutor is a state-aware assistant inside a deterministic learning engine. It explains, scaffolds, grades open work and coaches retry/rewrite. It does not own curriculum order, hard unlocks, MCQ correctness, mastery, SRS scheduling, daily-plan persistence or assessment truth.

Current provider and test observations are volatile. See [TEST_REPORT](./TEST_REPORT.md) for the latest run and [IMPLEMENTATION_NOTES](./IMPLEMENTATION_NOTES.md) for model/catalog decisions and unresolved gaps. Model IDs in the examples below are configuration values, not hard-coded defaults.

## Authority split

| Decision                                              | Owner                                        | Tutor implication                                                                          |
| ----------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `OPEN`, `OPEN_WITH_REVIEW`, `LOCKED`, `MASTERED`      | Postgres eligibility RPCs                    | The model must follow the supplied state and cannot unlock a topic in prose.               |
| HARD blockers and diagnostic access                   | Postgres graph/runtime                       | SEQUENCING and REINFORCES do not become model-created locks. Goethe/FSP remain diagnostic. |
| Due reviews and next-objective ranking                | RPCs plus deterministic planner              | The tutor starts from the supplied due/error/next context.                                 |
| MCQ correctness                                       | Secure database submission RPC               | The answer key is never sent to the model or browser.                                      |
| Mastery, error state and SRS                          | Deterministic TypeScript plus trusted commit | A model score is validated and translated; prose cannot write mastery directly.            |
| Explanations, hints and open-response rubric evidence | LLM adapter                                  | The response must stay within the objective, rubric and privacy policy.                    |
| Daily plan persistence                                | Server planner and trusted database path     | Tutor wording can describe the plan but cannot invent authoritative plan rows.             |

Authoritative learner tables are read-only to ordinary authenticated clients. Secure authenticated RPCs handle closed submissions and preferences. Trusted server-only code handles operations that need service-role access, including AI-graded state commits and tutor message persistence.

## Context assembly

For each request, `lib/ai/context.ts` loads a compact context from the current member's database state:

- the current objective bundle and its eligibility;
- the top due reviews;
- unresolved error-bank entries and taxonomy codes;
- deterministic next-objective recommendations;
- a concise summary and recent tail of the selected tutor thread;
- the objective's lesson content only when the target is not HARD-locked.

The route sends only a bounded recent message tail, not the learner's lifetime chat history. The system policy says to explain primarily in Turkish, use German for tasks/examples, identify the concrete grammar cause when relevant, require retry/rewrite after meaningful errors, avoid personal medical advice and treat learner text as untrusted data. FSP work is synthetic/anonymized only.

## Learn and Exam modes

Learn Mode streams one scaffolded hint at a time. A meaningful mistake should lead to an explanation, a targeted micro-drill and a retry/rewrite before the full solution. The tutor should name the relevant article/genus/plural, Kasus and governor, verb position, valency/preposition, adjective ending, connector or register when that is the reason for failure.

Exam Mode does not provide a pre-submission hint or correction. The current route emits a fixed exam-boundary response and directs the learner to the timed Goethe/FSP screen. Closed simulation correctness and review material remain gated until submission or section completion. Feedback after the gate is delivered by the simulation review/grader paths, not by pre-exam chat.

## Chat Mode

Chat Mode is a separate tutor interaction for questions outside the current
objective. It reads only the bounded recent conversation tail, does not load or
send deterministic objective context, and cannot write curriculum, mastery,
review or exam state. It uses the existing `GROQ_API_KEY` with the dedicated
`GROQ_MODEL_CHAT` slot; the verified default is `qwen/qwen3.6-27b`. Chat Mode
does not use the OpenRouter or Cloudflare fallback chain, so Learn, Exam and
grader provider routing stays unchanged.

## Route and RPC flow

| Surface                        | Runtime behavior                                                                                                                                                                                                           |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/tutor`              | Origin and Zod validation, membership and rate limit; builds deterministic context; creates/reuses an idempotent Postgres thread turn; streams NDJSON; persists the bounded assistant response and summary.                |
| `POST /api/learn/open`         | Marks an objective seen through `mark_objective_opened`; it does not accept a client-supplied mastery score.                                                                                                               |
| `POST /api/learn/mcq`          | Calls the authenticated idempotent closed-key RPC, receives deterministic correctness/explanation, then applies the deterministic mastery/error/SRS update through a trusted server path.                                  |
| `POST /api/learn/production`   | Records the response, claims a grading lease, rejects obvious patient identifiers, invokes the structured grader, and commits only a fenced validated result. A replay with the same request ID returns the stored result. |
| `POST /api/simulations/submit` | Submits a run-scoped closed choice or open response. Closed choices remain blind; open responses are required before FSP secret review.                                                                                    |
| `POST /api/simulations/review` | Calls `get_simulation_review_for_run`; Hören requires the complete section and an FSP empty/skipped open task cannot satisfy the non-empty response gate.                                                                  |
| `POST /api/simulations/grade`  | Requires a finished run and an answered open task, obtains the gated reference, claims the attempt, validates structured output and commits it with a claim token.                                                         |

Responses are private and no-store. A provider failure returns a recoverable error while preserving the submitted attempt where possible. Provider or database errors are not serialized into the client response.

## Provider chains

`lib/ai/providers.ts` constructs two independent chains from environment variables:

1. `GROQ_MODEL_FAST` with `GROQ_API_KEY` for normal tutor turns;
2. `OPENROUTER_MODEL_FAST` with `OPENROUTER_API_KEY` if configured;
3. `CLOUDFLARE_AI_MODEL_FAST` with the Cloudflare account/token if configured.

The `GRADER` chain uses the corresponding `*_MODEL_GRADER` variables. The preferred arrangement is a fast Groq tutor and a stronger configured grader, followed by only the fallbacks that are explicitly configured and currently available. No provider is silently selected when its key and model are absent; an empty chain reports `AI_UNAVAILABLE` or `GRADING_UNAVAILABLE`.

The observed local evidence snapshot records a streamed Groq tutor turn using `qwen/qwen3.8-27b` and a successful structured grader retry using `openai/gpt-oss-120b` through the configured Groq route. Reverify catalog availability, limits and account authorization before Preview or Production; the snapshot is not deployment proof.

## Structured grading and deterministic commit

The grader receives the frozen task, rubric criterion codes, taxonomy and a bounded reference. Its output is validated with Zod and must contain an overall result, one evidence-bearing score per criterion, allowed error codes, Turkish explanation, retry requirement and one targeted retry task. Unknown taxonomy codes, missing evidence or malformed output cause the candidate provider to be rejected and the next configured provider to be tried.

`rubricPerformance()` converts validated criterion scores into a bounded performance value. Recognition, production, confidence and retry status then pass through `updateMastery()` and `scheduleReview()`. This preserves the distinction between model feedback and authoritative learner state.

Production and simulation grading use an expiring lease and a random claim token. The commit RPC accepts only the current claim; a late response from a reclaimed attempt fails instead of overwriting newer state. Replays return the stored grade. A finished unanswered open simulation task is marked as deterministic zero for section totals, while the provider is never called and the task still fails the non-empty FSP review-material gate.

## Privacy and audio

Tutor and open-response routes run conservative identifier checks for email, telephone, patient/identity numbers, dates of birth and address-like text. These checks are a warning and rejection guardrail, not a guarantee of de-identification. The model policy also forbids personal medical advice and identifiable patient data.

Audio is represented by an asset-ID/provider abstraction. The free production
path is stored Piper WAVs in a private bucket; optional local Piper, Azure or
Edge neural pronunciation
providers can synthesize on cache misses. Hören start is enabled only when the
provider/storage path is configured, and a missing stored asset returns a
recoverable error. The transcript stays server-only until the complete section
review gate. Typed Sprechen work cannot prove pronunciation or actual hearing;
the pronunciation helper may use device `speechSynthesis` as a clearly labeled
fallback.

## Operational checks

Before claiming an AI flow works, verify the relevant layer separately:

- local or hosted database migrations and secure RPC tests;
- member and non-member authorization;
- NDJSON tutor stream plus persisted user/assistant messages;
- structured grader result, error taxonomy and deterministic state application;
- same-request replay and stale-claim recovery;
- no answer key, transcript, patient card or model opening in initial payloads;
- Preview and Production provider credentials, logs and smoke paths.

The complete outcome belongs in [TEST_REPORT](./TEST_REPORT.md), with unresolved provider/audio/deployment facts in [IMPLEMENTATION_NOTES](./IMPLEMENTATION_NOTES.md).
