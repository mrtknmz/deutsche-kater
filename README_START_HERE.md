# Start here

The only authoring inputs are the two corrected PDFs listed in [final-edition.json](tools/masterbook/final-edition.json) under `~/Downloads`. Run `npm run sources:verify` locally with Python and PyMuPDF to check both SHA-256 digests, page counts, rendering and text extraction. Neither PDF belongs in Git, CI or the Next.js build. There is no fallback. Old PDF and vocabulary importers are retired.

The installed lessons, exercise and vocabulary data, identifiers, audio and RPC contracts remain frozen for compatibility. Their regression tests do not authorize them as sources for new content. Rebuilding lessons and replacing the runtime data are a separate phase.

Open [README.md](README.md) for setup and [R19 execution status](docs/R19_EXECUTION_STATUS.md) for the current release. Run `npm run test:handoff` to verify the frozen runtime files and the source manifest and `npm run r19:db-test` for the isolated database checks.

For browser acceptance, set `R19_E2E_DEPLOYMENT_RECEIPT` to the ready Vercel Preview deployment receipt and run `npm run test:e2e`. Set `R19_E2E_ENGINE=webkit` to use WebKit. The suite confirms the separate Preview database before signing in and refuses production targets.
