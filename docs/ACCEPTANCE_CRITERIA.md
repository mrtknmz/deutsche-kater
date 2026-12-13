# R19 deployment and acceptance criteria

Updated 8 November 2026. These criteria describe the current R19 application. The former v5.x/310-objective/Groq/Goethe-FSP criteria are historical and must not drive the active system. The user's current decisions in AGENTS.md take precedence. Current release and actual evidence: [execution status](R19_EXECUTION_STATUS.md); current broad audit: [P30 plan](../artifacts/r19/P30/PLAN.md).

## Curriculum and learner state

- The active R19 edition has all 16 chapters, 183 topics, 404 objectives and 446 published activities. Counts must be checked against the locked source, not copied into a test as the only proof.
- Every topic remains readable. Reading, self-assessment, practice outcomes and private word preferences are distinct facts.
- Native/hosted checks protect two ordinary private members and the explicitly environment-gated QA member. Accounts and learning state remain separate under RLS.
- Closed keys and source authoring payloads stay server-only. A new question must not replace the source version of a previously submitted answer.
- The LLM does not choose closed correctness, curriculum order, unlocks, arbitrary mastery scores or authoritative schedules.
- No repeated clean cutover or old history deletion after the R19 cutover. Preserve current learner data.

## Authentication and private data

- There is no public signup flow in the app. A signed-in non-member still cannot read app data.
- Page and API guards reject anonymous access; private responses are not publicly cached.
- A caller cannot forge an owner, another member's record, practice truth, protected preferences or an old revision.
- Notes, bookmarks, personal words, drafts, sessions, conversations, answer history and Wortliste marks are tested with two different members.
- Service credentials, provider credentials, cookies and tokens are server-only and absent from artifacts/client bundles/logged request values.

## Actual user workflows

For each item, record the deployed input/version, environment, real interaction, resulting state and evidence. A successful route fetch alone is insufficient.

- Home, Today, all chapters/topics, practice hierarchy/search and progress hierarchy/search.
- Complete lesson text, translations, tables and diagrams; reading controls, continuation, read/self-assessment controls, notes/bookmarks and source-linked personal vocabulary.
- Closed and written submission, duplicate-request handling, natural source-bound feedback, retry of a saved answer and its original question version.
- Scoped persistent study, actual item counts, resume/recovery, skipping without fabricated recall and valid evidence for completion.
- Personal vocabulary preparation/editing/search/pagination, spelling and usage review, removal and conflict handling.
- Tutor topic search, a genuine cited answer, history/search/pagination, single deletion/clear confirmation, drafts and interrupted-turn recovery without duplicated user messages.
- Translation both ways, swap, pronunciation, abort/retry and stale-response protection.
- Wortliste source/type/level filters, random non-repeating passes, article/plural and sense-specific verb grammar, private marks, marked-only pool and word/full-example speech.
- Grammar comparisons, complete explanations before examples, genuine new examples, retry and valid lesson links.
- Allowed settings, preferred time on Today and cross-device saved state.
- Selected offline lessons and ready audio, cold offline reading/playback, source/account binding and logout purge.
- Retired Goethe/FSP/resources routes lead to the R19 curriculum. Do not restore the removed educational corpus to satisfy an old test.

## AI, audio and educational quality

- Active AI uses the project's configured Gemini 3.8 Live adapter. Do not silently substitute Groq, another model or browser speech.
- Preserve the approved Kore voice and all compatible ready recordings unless the user authorizes a voice change. Revised lessons require source-matched, reviewed replacement audio.
- Test real ready audio and real generated audio separately; correct bytes alone do not prove actual playback. Pause/cancel/seek/loop/resume and same-origin tab coordination need runtime evidence.
- Explain in natural Turkish for a Turkish-native German learner. State the scope of a rule and retain its qualifications; do not turn one example into an absolute rule.
- Typed work cannot establish hearing or pronunciation. Generated feedback is not an official exam result or arbitrary mastery assessment.
- Word-source coverage and reviewed/generated card coverage are separate. The B2 model-paper selection is not a complete official B2 word list. Do not claim that future AI output has already been reviewed.

## Layout and accessibility

At phone/tablet/desktop widths and in both themes: no body overflow, clipped controls, unintended overlays or unusable focus order. Tables may scroll within their frame. Test open dialogs, menus, comboboxes, result/empty/error states and keyboard actions, as well as page surfaces. Dark theme uses an AMOLED-black page background. Maintain the approved paper/ink/Pirinç/Yankı design and restrained wording.

## Release gates

- Handoff verification before product changes; pinned dependencies and correct checkout/root.
- Appropriate lint/types/unit/native database checks and production build. Tests must cover the changed behavior, not merely repeat its implementation.
- Real isolated Preview API/UI/AI/audio acceptance before promotion; inspect relevant runtime failures and recover them.
- Compare local uploaded source hashes with the deployment's src tree. Raw publisher PDFs, source authoring data, closed keys and secrets must not enter the public upload/client boundary.
- Same verified release on both canonical hosts; public access/asset checks plus normal authenticated runtime checks. Restore bounded QA artifacts without deleting original history.
- Report what changed, what was actually verified and what remains open. Do not equate old green checks, a compile, a narrow smoke or the absence of visible bugs with full completion.
