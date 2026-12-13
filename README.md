# Deutscher kater

Deutscher kater is a private German study space. Only the corrected Final Edition Masterbook and Wortschatzbook may be used for new content. See [source verification](README_START_HERE.md). The installed course and API remain unchanged until a separate content migration. Both [Vercel](https://deutscher-kater.vercel.app) and [Pages](https://deutscher-kater.pages.dev) use the same production data.

Use Node.js 24 and run `npm ci`, `npm run test:handoff`, `npm run check`, and `npm run r19:db-test`. The database test creates its own isolated PostgreSQL instance with synthetic members. It never connects to production. Copy `.env.example` and use only the approved environment for application development.

The runtime files and source checksums are locked by `MANIFEST.json`. [Current delivery status](docs/R19_EXECUTION_STATUS.md) records the hosted checks. [Database notes](database/README.md) describe the local and hosted boundaries.
