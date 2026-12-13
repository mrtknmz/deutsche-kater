# Current-chat execution policy — 2026-11-04

The user's latest explicit instruction replaces every earlier fixed model/effort or worker/reviewer split in this project. All planning, R19 objective authoring, code/SQL/UI changes, review, tests, debugging and deployment run in this same chat using the model and reasoning effort active at the time. No subagents, separate model handoff, automatic model changes or model-availability gate.

Critical security, pedagogy and release checks remain required; perform them in this chat and do not describe them as independent external review. Record actual source hashes, changed files, test results and remaining limitations. Resolve errors here; do not repeat failing actions without a changed hypothesis.

This governs development work. It does not silently replace the site's runtime tutor provider or alter Auth/RLS boundaries. R19 is the curriculum source, and the old 310-objective count is not binding.

The user removed quota checks and all percentage-based stopping. Do not measure or track quota. Before compaction or an explicit handoff, update the root checkpoint and current project prompt with verified state and a direct next action. The user runs /compact.
