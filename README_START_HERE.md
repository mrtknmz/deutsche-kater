# Start here

Open [README.md](README.md) for setup and [R19 execution status](docs/R19_EXECUTION_STATUS.md) for the current release. Run `npm run test:handoff` to verify the locked R19 source and `npm run r19:db-test` for the isolated database checks.

For browser acceptance, set `R19_E2E_DEPLOYMENT_RECEIPT` to the ready Vercel Preview deployment receipt and run `npm run test:e2e`. Set `R19_E2E_ENGINE=webkit` to use WebKit. The suite confirms the separate Preview database before signing in and refuses production targets.
