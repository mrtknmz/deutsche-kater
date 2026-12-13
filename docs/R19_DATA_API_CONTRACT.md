# R19 source, learning and runtime contract

Status: P2 source package complete; database and application integration are pending. This developer document does not appear in lesson content.

## Locked package and identities

`content/r19/release.json` binds `corpus.json`, the manual objective inventory, assessment assignments and `r19_learning_objectives.json` by SHA-256. Rebuild with `npm run r19:objectives` and `npm run r19:contract`; neither command rereads external coursebooks or runs OCR. The application build consumes repository artifacts and never requires the Desktop source folder.

- Edition UUID: `45c52e21-1a5e-5055-b1e5-2d3035261c68`.
- Curriculum UUID: `a1eeff47-0d7a-506a-99c0-4f51edd44b57`; code `DEUTSCH_R19`, version `R19`.
- Sixteen chapters, 183 topics, 404 learning objectives, 2,337 source nodes, 2,155 teaching nodes and six final diagrams.
- UUID v5 namespace: `2cdbd4c5-6e24-58a3-bf37-6f979db01c77`; names are `R19/<kind>/<source-id-or-objective-key>`. Object identities do not depend on array order or mutable titles.
- Topic source IDs remain `r19-t001`; route codes remain `R19-T-001`. Objective keys remain semantic; codes are `R19-O-001` through `R19-O-404`. These distinct codes satisfy the existing three-digit validation shape. Topic and objective identifiers are never interchangeable.
- Source chapter UUIDs also identify the corresponding `curriculum_phases` rows; topic UUIDs identify the corresponding `modules` rows. This is a one-to-one adaptation of the real 16/183 structure, with no legacy A1–FSP phase partition.
- Each objective belongs primarily to its earliest bound topic and may link to many other topics. The full node-to-objective relation is retained. All unsupported CEFR fields are SQL/JSON null; no level is guessed from a heading.

## Database model

The following are the target schema names, not a claim that they have been deployed. Create migrations with the Supabase CLI before editing their generated paths in `supabase/migrations/`.

| Table | Required data and integrity |
| --- | --- |
| `material_editions` | `id`, `code`, `curriculum_id`, `pdf_sha256`, `corpus_sha256`, `objectives_sha256`, `is_active`, timestamps. One active edition globally; staged imports remain inactive. |
| `material_chapters` | Chapter UUID/phase FK, `edition_id`, `source_id`, `title`, `de_title`, `sort_order`, PDF page range. Unique edition/source and edition/order. |
| `material_topics` | Topic UUID/module FK, `edition_id`, `chapter_id`, `source_id`, `topic_code`, `anchor`, titles, `sort_order`, `pdf_page_start`, exact `body_markdown`, `body_sha256`, `trailing`. Unique edition/source, code, anchor and order. |
| `material_nodes` | Node UUID, `edition_id`, `topic_id`, `source_id`, `sort_order`, `kind`, offsets, `leading`, exact `markdown`, `tree` JSON and `source_sha256`. Composite relationships prevent cross-edition links. |
| `material_diagrams` | Diagram UUID derived from anchor, edition/topic/after-node references, anchor, title, caption, full final diagram JSON and PDF page. Use final P1 diagrams only. |
| `material_node_objectives` | Edition, node and objective FKs; unique node/objective pair. Covers every teaching node without inventing one goal per sentence or word. |
| `user_material_reading` | User, edition and topic key; first/last opened timestamps, explicit read timestamp, nullable self-assessment and timestamps. Owner-only reads; no direct browser writes. |

Extend `learning_objectives` with `material_edition_id`, `objective_key`, `scope_tr`, `success_criterion_tr` and `activity_eligibility`. `module_id` points to the primary topic; `description` holds the learning outcome, `version` is 19. Make CEFR FKs nullable. The original `user_objective_state`, exercise, review, error and daily-plan tables remain the single deterministic learning engine.

Extend new `exercises` and relevant attempt/plan records with edition identity. Existing `exercise_options`, `exercise_option_keys` and `exercise_solutions` remain separate; keys and explanations are server-only until valid submission. Item metadata also identifies its reviewed source nodes and content hash. Eligibility metadata is not an authored question bank.

Keep Auth identities, `profiles`, `private_app_members`, compatible preferences and fixed lookup tables. Repoint preferences to the R19 curriculum. Stage new rows separately; delete only the enumerated legacy corpus/history rows at the tested cutover. Never truncate all public tables or preserve an old educational archive. No browser or stale tab can continue writing legacy state after activation.

## Evidence and assessment

`assessment.authoring.json` assigns every goal explicitly to one profile:

| Profile | Goals | Meaning of a valid closed result |
| --- | ---: | --- |
| `FORM_MEANING` | 347 | Written form/meaning knowledge in the assigned items. |
| `LEXICAL_CONTEXT` | 35 | Written lexical choice in context. |
| `READING_INTERPRETATION` | 5 | Interpretation of the assigned written material. |
| `WRITTEN_COMMUNICATION` | 8 | Supporting knowledge; does not establish writing competence. |
| `SPOKEN_INTERACTION` | 9 | Supporting knowledge; does not establish speaking or listening competence. |

All open responses receive formative feedback; the model cannot set mastery. Reading, self-assessment, TTS playback and typed roleplay are separate from measured language performance. A text-to-speech voice is not a listening exam, and a typed response is not a speaking assessment. Practice state may reflect only the reviewed evidence dimension and authored items; it never means universal command of every source example or official exam readiness.

No HARD edges are authored. All topics are freely readable. Source order is advisory, and repeated node/goal links support review. Explicit later SEQUENCING/REINFORCES rows require source evidence; the legacy graph is not reused. Review profiles are the general `R-GRAM`, `R-LEX` and `R-SKILL`; old exam/FSP profiles and old mappings are retired at clean cutover.

## Read and write boundaries

All runtime reads require a currently authorized private member and the active edition. Personal queries additionally use the current Auth user. New material tables have RLS and explicit grants; RLS alone is not a grant. Views use invoker security. Privileged RPCs need a checked member, explicit edition/object relationships, an empty or fixed search path and narrowly granted execution. Answer keys remain inaccessible to browser roles.

The source adapter supplies these operations to existing application services:

- `r19_get_catalog()` returns chapter/topic metadata, linked objective summaries and the caller's reading state; full text is loaded per topic.
- `r19_get_topic(p_topic_code)` returns the exact topic nodes, final diagrams and goal summaries for `R19-T-*`; unknown or inactive codes fail closed.
- `r19_search(p_query, p_limit)` returns bounded source-node matches and their topic anchors. Search indexes only active R19, including tables and captions; no old-content fallback.
- `r19_record_reading(p_edition_id, p_topic_code, p_event, p_self_assessment)` handles `opened`, `read` or `self_assessed`. Prefetching is never a reading event; these writes never update objective mastery.
- `r19_get_progress()` separates read topics, self-assessment, reviewed practice evidence, due review and unmeasured goals. Zero attempts means unmeasured, not failed.
- Practice submission wrappers require edition, item identity/content hash, validated response, confidence and idempotency request UUID. The existing trusted grading/state path owns correctness and scheduling. Supporting communication items cannot promote whole-goal mastery. Legacy submission entry points lose access or perform the same active-edition guard.
- Tutor requests select an active R19 topic/objective or retrieve relevant R19 nodes. Compact state and source context replace the current `context:null` path. Model wording cannot change eligibility or stored scores. Retry/error records remain tied to the source objective and current user.
- Source audio requests resolve edition, node and an allowed text segment on the server; selected text must belong to the active source. Keep the working free German/Turkish voices, cancellation and no-autoplay behavior. No old fixed A1/FSP token list is used.

Write requests from an inactive edition return a stable stale-material error; the UI asks the learner to refresh in natural Turkish. Cache keys include edition/content hash and user identity where personal state is involved. Source metadata and authoring/audit notes stay outside the learner's book body.

## Completion boundary

The compiler's complete package and passing unit tests prove source identities, references and assessment boundaries. They do not prove database migration, live RLS, an authored exercise bank, tutor behavior or publication. P3 implements and tests the schema/RPCs in isolation, P4 connects lessons/search/audio, P5 connects the remaining learning paths, P6 validates them together, and P7 performs the clean Production cutover and verifies both canonical hosts.


## P3 implemented transport

Three forward migrations now implement the source and practice foundation in Preview. `lib/r19/types.ts` validates actual DB responses; `lib/r19/source.ts` is member-bound and request-cached, verifies full lesson reconstruction/node hashes and maps stale editions to HTTP409. Nothing reads the Desktop book folder at runtime.

- `r19_get_practice(p_objective_code)` returns the active goal, linked source topics, safe published item payloads, eligibility and review profile. Options have no keys. Review mappings/items will be authored in P5.
- `r19_submit_closed(p_edition_id,p_exercise_code,p_content_sha256,p_selected_option_order,p_confidence,p_response_ms,p_request_id)` delegates capture to the existing replay-safe MCQ ledger. Identity and full replay payload are checked. Only reviewed closed evidence can later use the deterministic state engine.
- `r19_submit_open(p_edition_id,p_exercise_code,p_content_sha256,p_response,p_confidence,p_request_id,p_retry_of)` captures a formative response; no score or mastery is written. Cross-user retries are denied.
- `r19_finish_feedback(p_user_id,p_edition_id,p_attempt_id,p_claim_token,p_feedback,p_provider,p_model)` is service-only and fenced. It records formative/support feedback and optional attempt annotations, never objective mastery/SRS. Allowed feedback fields: summaryTr, strengthsTr, suggestionsTr, correctedText, errors, retryRequired. Model state/grade fields are rejected.
- The existing tokenized `apply_learning_result` now also checks current source/hash, closed evidence eligibility and deterministic key result. It preserves the existing single engine, optimistic state update, request replay and grading lease fencing. Open or communication-support attempts cannot enter it.
- Shared navigation/view, item/options/links, owner state and attempts select only the active source. State/review/error/plan triggers reject stale or unsupported writes. Legacy MCQ/open-capture bypasses, objective-open score records and retired exam RPC entry points lose direct client/service access.

Native PostgreSQL integration:24 checks PASS, including actual response schemas and the actual TypeScript deterministic engine. Preview: three migrations, complete inactive source staging, real member RPC checks under temporary activation, then rollback (zero active editions/reading rows). Security advisor findings decreased from25 to8 authenticated public definer entries; no new advisory. This is DB/API proof, not browser, authored bank, live provider or deployment proof.


## P5 tutor contract in progress

`20261104192916_r19_tutor_source_ledger.sql` is local-only and passed native DB checks. It adds material_edition_id to tutor threads/messages, validates current edition/member/owner/source-node relationships and revokes old begin_tutor_turn. Source refs are arrays of {topic_code:R19-T-xxx,node_id:r19-txxx-nxxx}, max30; empty is allowed for ordinary conversation. JSON stores edition_id, mode:chat, request_topic_code (explicit request identity), focus_topic_code (explicit topic or first retrieved source), source_refs.

Service-only r19_begin_tutor_turn(user,edition,thread,request,message,topic_code,source_refs) returns UUID and enforces exact request replay. r19_finish_tutor_turn(user,edition,thread,request,message,source_refs,provider,model) returns the committed first answer and its metadata; concurrent regeneration cannot replace it. Chat never writes measured practice.

The new HTTP backend requires editionId equal to the deployed R19 ID; returns NDJSON thread,sources,text,done/error. Old browser requests without edition get409. Source links are generated server-side from checked catalog/ref IDs; model URLs are not trusted. Frontend alignment and Preview application are still pending. Latest HTTP test file was syntax-fixed but unrun at the4%stop; resume with npm run check.
