# Deutscher Kater

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Stack: Next.js 16 + Supabase + AI SDK](https://img.shields.io/badge/Stack-Next.js%2016%20%7C%20Supabase%20%7C%20TypeScript-3ecf8e.svg)](#tech-stack)

An open-source **CEFR B1/B2 German language learning & exam preparation platform** (Goethe / telc / FSP) featuring a structured grammar and vocabulary corpus, interactive study workflows, spaced drills, audio synthesis, and an AI tutor.

Live deployment: [deutscher-kater.vercel.app](https://deutscher-kater.vercel.app)

## Features

- **Structured Masterbook & Vocabulary Corpus (`content/r19/`):** Checksum-verified curriculum (`MANIFEST.json`) with topic comparisons, error taxonomy, and chapter progress tracking.
- **Interactive Practice & Exam Simulation:** Timed exam simulations, Goethe & FSP practice views, error notebooks, and daily study queues.
- **AI Tutor Engine:** Multi-provider Vercel AI SDK integration (`@ai-sdk/groq`, `@openrouter/ai-sdk-provider`, OpenAI-compatible endpoints) with metered trial logic and structured grading workflows.
- **Hardened PostgreSQL / Supabase Schema (`database/`):** Row-Level Security (RLS) policies, authoritative state RPCs, isolated embedded-PostgreSQL test harness (`npm run r19:db-test`), and accessibility tests (`@axe-core/playwright`).

## Tech Stack

- **Runtime:** Node.js 24, Next.js 16, React 19, TypeScript 6
- **Database & Auth:** Supabase / PostgreSQL (with `embedded-postgres` isolated test suite)
- **Testing:** Vitest, Playwright, Axe accessibility checks, custom client-boundary security audit

## Local Development & Verification

```bash
cp .env.example .env.local
npm ci
npm run test:handoff
npm run check
npm run r19:db-test
```

The database test suite spins up an isolated local PostgreSQL instance with synthetic test users and never connects to production.

## Related Open-Source Projects

Maintained by [Mert Kanmaz (@mrtknmz)](https://github.com/mrtknmz):
- **[Misto-der-Arzt](https://github.com/mrtknmz/misto-der-arzt)** — Emergency-department clinical workspace & radiology drafting platform
- **[Galanthus](https://github.com/mrtknmz/galanthus)** — Cross-platform media center (Web, Android TV, Cloudflare Workers)
- **[MistoISG](https://github.com/mrtknmz/mistoisg)** — Occupational medicine (İşyeri Hekimliği / İSG) study platform

## License

Licensed under the [MIT License](./LICENSE).
