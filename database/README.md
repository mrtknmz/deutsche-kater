# R19 database

Run `npm run r19:db-test` from the application root. This creates a temporary PostgreSQL instance, applies the baseline schema and R19 migrations, stages the locked R19 source and practice bank, and verifies membership, data access, study state, and the cutover with synthetic records.

The SQL files in this folder supply baseline schema to that test. Hosted changes use the dated files in `supabase/migrations/` and the reviewed, environment-specific release procedure in [R19 execution status](../docs/R19_EXECUTION_STATUS.md). Running the local checks cannot change hosted data.
