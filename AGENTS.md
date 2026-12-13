# AGENTS.md — Deutscher kater / R19 transition

## Current user decisions — 2026-11-04

All planning, implementation, review, testing, debugging and deployment work stays in the current chat and uses its active model and reasoning effort. Do not spawn subagents or switch to a separate reviewer model. See [docs/MODEL_ROUTING_POLICY.md](docs/MODEL_ROUTING_POLICY.md).

R19 is the new source for the entire education system, not a Resources-page attachment. Create learning objectives from R19; the legacy 310 count is not binding. Preserve all 16 chapters and 183 topics without treating topic count as objective count. Remove the old educational corpus and usage history at the verified clean cutover; preserve Auth identities and membership. Do not perform this deletion before the R19 replacement is ready and tested.

The implementation plan is `/Users/mert/Desktop/deutsch quell/output/masterbook-system-plan-2026-11-04/MASTERBOOK_SYSTEM_INTEGRATION_PLAN_2026-11-04.md`. Current work status is in `docs/R19_EXECUTION_STATUS.md`. The old v5.x source files and their counts are transition inputs, not the new curriculum specification.

The user removed the quota-based check and stop rule. Continue from `/Users/mert/Desktop/deutsch quell/checkpoint.md`; save a handoff before compaction when needed. The user runs `/compact`. Do not run quota tracking or reset automations.

Read before editing:
1. `README_START_HERE.md`
2. `docs/PROJECT_CONTEXT.md`
3. `docs/REQUIREMENTS_TRACEABILITY.md`
4. `docs/RUNTIME_PEDAGOGY_SPEC.md`
5. `docs/AI_TUTOR_SPEC.md`
6. `docs/UI_UX_SPEC.md`
7. `docs/ACCEPTANCE_CRITERIA.md`
8. `docs/CURRENT_EXTERNAL_FACTS.md`
9. `database/README.md`

## Handoff integrity
Before changing application code, run:

```bash
python3 tools/verify_handoff.py
```

It must report `HANDOFF VERIFY PASS`. The script validates package-relative references, JSON/PDF/XLSX readability, payload SHA-256 hashes and secret-scan invariants against `MANIFEST.json`. If it fails, treat the handoff as corrupted/incomplete and fix or report that before proceeding.

## Immutable product decisions
- R19 is the sole target educational corpus. The legacy v5.x content is not a fallback source.
- Private app only: `mert` and `kardelen`, plus the existing explicitly gated test-member exception; no public registration.
- Shared curriculum, completely separate learner state under RLS.
- Default daily target is 180 minutes, user-adjustable.
- All R19 topics remain readable in full. Reading and measured mastery are distinct; the learner controls study depth and repetition.
- Only source-supported HARD relationships may constrain optional practice. SEQUENCING is advisory and REINFORCES is review exposure. Do not copy the legacy graph.
- Legacy Goethe/FSP material is removed at clean cutover; do not claim R19 proves full official exam coverage.
- Once unlocked/mastered, decay may cause OPEN_WITH_REVIEW, never re-locking.
- The LLM never owns curriculum order, unlock decisions, MCQ correctness, SRS schedule, or arbitrary mastery scores.
- Closed answer keys, Hören transcripts and FSP patient cards are server-only.
- Prefer secure submission/review RPCs over routine service-role reads.
- Hören transcript review is released only after the complete Hören section is submitted; FSP patient-card/model review only after the open task submission gate.
- Authenticated users must not directly write `simulation_attempts`; use secure RPC/server paths.
- Authoritative learner-state tables are read-only to ordinary authenticated clients; use vetted RPCs or trusted server-only deterministic writes. Never let the browser set mastery/review/error/assessment truth.
- FSP uses synthetic/anonymized practice only; never encourage identifiable real-patient data.
- Do not deploy/upload raw Menschen/Sicher publisher PDFs.
- Structured Goethe Lesen source passages are member-readable from simulation-set metadata; they are not secrets.

## Engineering priority
1. correctness/security
2. pedagogical validity/determinism
3. privacy isolation
4. reliability/tests
5. accessibility/usability
6. visual polish
7. performance

## UI
Use `namethatui.com` as a current pattern vocabulary/reference, not a style clone. Apply Steps, Card, restrained Bento Grid, Progress, Accordion/Disclosure, Tabs only for peers, Scrollspy, Breadcrumbs, Segmented Control, responsive navigation, Command Palette, Alerts, Skeletons, Toasts, Sheets/Drawers, Combobox and Tables semantically.

## Execution
This is an autonomous build-and-deploy task. Do not stop at a scaffold or plan. If a real external credential/login is missing, finish all unblocked work first, then ask only for the exact blocking credential/action. Never ask the user to restate requirements already present here.

Publish the verified same R19 release to both https://deutscher-kater.vercel.app and https://deutscher-kater.pages.dev as explicitly requested by the user. Preserve full application behavior on both hosts; a static substitute that drops Auth/tutor/runtime is not acceptable.

Do not claim completion until database integrity/RLS/runtime tests, local build/tests, Preview smoke tests and authenticated Production smoke tests pass on both hosts.
