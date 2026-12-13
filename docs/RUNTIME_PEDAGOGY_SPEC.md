# R19 runtime pedagogy

Updated 8 November 2026. This specification supersedes the historical v5.x simulation/310-objective workflow. R19 is the active learning source; Goethe vocabulary is an explicitly separate Wortliste supplement. [Acceptance criteria](ACCEPTANCE_CRITERIA.md) define the runtime proof required.

## Reading and study

All 16 chapters and 183 topics remain available in full. The learner chooses order, depth and repetition. Source-supported relationships may inform suggestions; the retired dependency graph must not constrain R19. A read mark or a learner's self-assessment does not establish measured practice success.

Today and study sessions use actual stored preferences, review/error evidence and source-supported activities. Show the actual number of available items. A skipped step is a skip, not an answer or a successful recall. Sessions keep their source scope and continuation state; conflicting or foreign evidence cannot complete a step.

## Practice and feedback

The current 404 objectives map to 446 activities. Closed correctness is deterministic and server-owned. Written answers retain the submitted text and question version; a failed feedback call must allow recovery without creating another submission. Feedback explains the grammatical reason, preserves valid alternatives and gives a concrete corrected example when useful. A model must not manufacture measured proficiency, exam scores or unlock decisions.

German is taught through connected, natural Turkish prose. Establish the relevant rule before examples, retain context and exceptions, and distinguish a general tendency from a necessary rule. Avoid mechanical headings, examiner jargon, commands, slogans and explanations of how the product was made.

## Personal vocabulary and follow-up

Personal vocabulary stays bound to the selected R19 passage. Recognition self-report, exact spelling and formative sentence usage are different evidence. Save/review requests are idempotent; a stale revision must not overwrite newer work. Additional transfer practice refers to the original error and source, uses distinct questions and keeps delayed review separate from immediate retry.

Wortliste marks are private preferences, not mastery/SRS scores. Its source selection, generated examples and reviewed-card coverage must be reported separately. Articles/plurals and case/preposition/auxiliary information must refer to the selected sense; nearby time/place phrases are not automatically governed verb prepositions.

## Voice and offline study

Use the approved GeminiLive/Kore lesson profile. Preserve both German and Turkish words and their pronunciation, without reading a lesson title as part of its body. Ready recordings and generated parts retain source/version bindings. Audio/text matching, actual playback, cancellation, resume and tab focus have separate proof.

Offline storage is limited to deliberately saved lessons/ready recordings and is account/source bound. Logout removes private local drafts and offline audio. An offline lesson must not expose closed keys or another member's content.

## Scope of claims

R19 does not revive the old official-exam/simulation corpus. The retired Goethe/FSP pages redirect to the curriculum. Historical exam SQL/RPCs may still need access protection, but their old coverage/counts are not current teaching requirements. Do not imply that typed work proves speaking/listening or that all future generated text has been reviewed.

Current implementation references: lib/r19/source.ts, lib/r19/practice.ts, lib/r19/word-learning.ts, lib/r19/study-session.ts and lib/r19/targeted-learning.ts. Treat code and fresh runtime evidence as authoritative when reviewing this document.
