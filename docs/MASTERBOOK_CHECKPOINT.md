# Masterbook source-replacement checkpoint

Updated 2026-10-11. Planning source: Claude Opus 5.5 High, read-only plan
`Deutscher Kater — Masterbook İçerik Değişimi: İcra Planı`.

## Current position

B0 (read-only live-truth discovery) and B1 (local recovery backups and source
PDF intake) are complete. The exact 112-page PDF is copied to
`materials/masterbook/masterbook.pdf` with SHA-256
`530aaee71fff7dc26dac7bd5f90d0b5e6d42749d98c9b24018946d2388abeb6a`. Both
integrity checks pass: `verify_handoff.py` and `verify_runtime_overlay.py`.

Production still has the old release: 310 active objectives, 1,550 published
content items at database version 5, 721 published exercises, and 10
published simulation sets with 152 tasks. Aggregate state counts show three
active members (Mert, Kardelen, and the optional Preview member), one
objective-state row, and a 16-item daily plan. No row content was read. All
listed public tables report RLS enabled.

The Vercel Production deployment is `READY` and redirects unauthenticated
visitors to `/login`. `deutscher-kater.pages.dev` currently returns NXDOMAIN;
the Cloudflare account is accessible but there is no Pages project named
`deutscher-kater`. The requested reverse-proxy plan has not been implemented.

## Decisions from the user

- The attached 112-page PDF is the only teaching source.
- Closed practice can use only the PDF's own wrong/right pairs and contrast
tables; do not write new teaching examples. Archive the old 721 exercises.
- Remove Goethe/FSP from learner navigation and preserve their stored history.
- Keep learner-facing language natural; omit production, suitability, and
source/provenance explanations and robotic checklist headings.
- No human philologist approval gate.

## Open facts

- Vercel Preview has the expected Supabase variable names, but the exact
database target is not verified. The CLI refused to export secret values;
the local `.env.local` has no Supabase URL or service-role key. Never expose
those values in chat.
- The active Codex model's exact variant and effort are not exposed by the
available runtime metadata. The Opus plan assigns GPT-6 Luna Max MAX for
execution; do not claim that assignment was verified unless it becomes
observable.
- Local `vercel`, `wrangler`, `psql`, and `supabase` binaries were absent.
Official Vercel/Wrangler CLIs were invoked ephemerally for read-only discovery;
no project dependency was added.

## B1 recovery evidence

- Workspace archive: `/Users/mert/Desktop/deutsche-kater-backups/pre-masterbook-20261011T1435Z.tgz`, SHA-256 `601b8e23e9767354ba9cf318d7ab4165444bde9d5c4096218ebd0decd99f50b1`; 522 members, archive scan passed.
- Production logical row export: `/Users/mert/Desktop/dm-production-backups/masterbook_20261011/`; its manifest records hashes and row counts. All 69 `public` tables and 15,563 rows matched live table-count metadata. Exports are JSON row data only, queried in separate reads rather than one transaction snapshot; no restore was performed. File permissions are `0600`, directory `0700`. The backup excludes Supabase Auth records, storage blobs, DDL, grants, policies and platform schemas.

## Next single task

B2: extract and audit the requested PDF, including page-level structure, examples, tables and rendered layout. Keep it as the single learner-facing teaching source. Preserve the old app and learner data until the additive migration is designed and tested.

No application code, hosted database, learner state, deployment, or Cloudflare project has been changed. The only project-tree change so far is the exact PDF copy and internal checkpoints. Do not repeat B0 or B1 checks unless their inputs change.


## B2.1 DONE — pages 1–24 (2026-10-11)

The source and plan hashes remain bound to this run: PDF
`530aaee71fff7dc26dac7bd5f90d0b5e6d42749d98c9b24018946d2388abeb6a`; plan
`ec6359f50ae18b956e95b74b7cd19451df3ab5922b342c6bca57d9c8ab38ff3b`. Pages
1–24 have deterministic 110 dpi PNGs and structured JSON; all 24 have passing
normalized non-chrome token coverage and were individually visually inspected
against their JSON. The batch contains 35 tables and 149 data rows. Pages 14
and 21 have documented structural corrections; no reading-order override was
needed and no page was blocked. Extractor marking mode verifies the PNG hash
and 110 dpi render before setting `visual_verified: true`.

## B2.2 IN_PROGRESS — pages 25–56 (2026-10-11)

Continue with only the bounded pages 25–56: extract, render at 110 dpi, inspect
each page PNG against JSON, resolve or block per the two-attempt rule, and record
hashes and verification in `artifacts/masterbook/CHECKPOINT.json`. Do not begin
B2.3 or any later phase in this run. Pre-existing local application-source edits
from earlier work remain outside B2 and unvalidated; no hosted database, learner
state, or deployment was changed during B2.
