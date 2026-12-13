# Current requirements traceability

The old 310-objective/Goethe/FSP matrix is historical, preserved in `artifacts/r19/P31/baseline-docs`. Current R19 decisions and AGENTS.md take precedence.

| Requirement | Current implementation or proof |
| --- | --- |
| R19 as whole-system source | `content/r19/release.json`, `lib/r19/source.ts`; P30/source-render-final.json |
| 16 chapters / 183 topics / 404 objectives / 446 activities | Locked R19 handoff, current source/RPCs; P30/final-receipt.json |
| Full lessons and learner-controlled repetition | Current lesson pages and reading/study controls |
| Private members and isolated state | `lib/auth/member.ts`, RLS/server paths; P30/broad-api.json |
| Deterministic correctness/mastery/review | Learning engine/R19 RPCs and native tests; AI has no scoring authority |
| Old answer retains original question | `r19_activity_versions`, saved-attempt detail; P28/P30 receipts |
| Natural Turkish teacher prose | R19 source, `lib/ai/r19-context.ts`; P31/TEACHER_REVIEW.md |
| Gemini 3.8 Live for active AI | `lib/ai/gemini-live.ts`; no silent provider fallback |
| Approved bilingual voice/private ready audio | Narration voice/routes; unchanged P30 inputs |
| Hierarchical practice/progress and scoped study | Current pages/components; P28/P30 UI evidence |
| Early follow-up practice separate from scheduled review | P38/ACCEPTANCE.md, P38/production-member-final.json |
| Personal words, notes, bookmarks and drafts | R19 personal routes; P30 save/reload/remove/CAS proof, P31/draft-final.json |
| Tutor search/history/recovery/deletion | Tutor components/routes; P30/teacher-final.json and tutor-recovery.json |
| Translation and word/example pronunciation | Translation/Wortliste speech; P29 audio, P30 live translations |
| Wortliste lookup and marked pool | Wortliste source/components; P31/lookup-ui.json and5416queryaudit |
| Unified private search and grouped passages | Search page/route and shell; P30 production-member-final.json |
| Offline lessons/ready audio and logout cleanup | Offline store/service worker; P30 cold-offline audio and P31/account-offline.json |
| Retired exam routes stay retired | Current redirects; P30 final browser checks |
| Responsive paper/ink/AMOLED design | Current globals/shell; P30/COVERAGE.md |
| Same full app on both hosts | P31 source/public/member receipts; Pages gateway |
| Same-chat model; no quota stop or subagents | AGENTS.md, MODEL_ROUTING_POLICY.md, root checkpoint |

This matrix points to evidence, not a guarantee about every future AI output. P31/PLAN.md's bounded audit is complete; its RELEASE/COVERAGE distinguish remaining optional maintenance from shipped fixes. The broader improvement goal remains active.
