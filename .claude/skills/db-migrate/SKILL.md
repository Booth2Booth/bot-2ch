---
name: db-migrate
description: Generate a Drizzle migration for D1 from schema changes, review it, and optionally apply it locally
disable-model-invocation: true
allowed-tools: Bash(pnpm *:*), Bash(ls:*), Read, Glob, Grep
argument-hint: "--generate-only"
---

# DB Migrate

Generate and verify Drizzle migrations for D1 after schema changes.

Paths (design spec §3.3): schema in `apps/web/src/db/` (drizzle schema), migrations in `apps/web/src/db/migrations/`.

`apps/web/drizzle.config.ts` points at both. The Worker config is `apps/web/cloudflare.config.ts`, used by the `cf` CLI: there is no wrangler config.

## Step 1: Detect Schema Changes

Compare current schema files against the latest migration snapshot:

```bash
ls -la apps/web/src/db/migrations/meta/
ls apps/web/src/db/
```

## Step 2: Generate Migration

Run Drizzle Kit to generate migration SQL from the schema diff:

```bash
pnpm -C apps/web exec drizzle-kit generate
```

If no changes are detected, report "No schema changes found" and stop.

## Step 3: Review Generated SQL

Read the newly generated migration file and verify:

1. Table names match schema definitions
2. Column types are correct
3. Foreign keys and indexes are present (e.g. `threads(board_slug, last_posted_at DESC, id)`)
4. No destructive operations (DROP TABLE/COLUMN) unless intended
5. **SQLite limits:** no `ALTER` that SQLite cannot do in place (changing a column's type, adding a constraint or FK to an existing column, dropping a PK / UNIQUE column). drizzle-kit turns those into a table rebuild (`__new_<table>` + copy + drop + rename): hand-edit it and wrap it with `PRAGMA defer_foreign_keys = on` (design spec §4).
6. **Keys intact:** `posts` keeps `PRIMARY KEY (thread_id, no)` and `UNIQUE (principal, idempotency_key)`; `post_attachments` keeps `PRIMARY KEY (thread_id, no, idx)`. Numbering correctness depends on them.
7. **FTS5:** drizzle-kit does not generate FTS5 virtual tables or their triggers. They live in hand-written custom SQL migrations (`drizzle-kit generate --custom`); check that a schema change to `posts` did not leave those triggers out of date.
8. **Deploy order:** a migration is applied before the new code goes live, so the code that is live now must keep working on the new schema. If it would not (a rebuilt table or index, rewritten rows that the old code goes on writing), ship code that runs on both schemas and make the first line of the file `-- Apply after the deploy of <the code it needs>`. The deploy skills and `docs/deploy.md` pick the files to hold back by exactly that text. No later migration may depend on such a file.
9. **Cost:** an index adds a written row to every insert that touches it, and a dropped one can turn a lookup into a scan. `pnpm -s -w d1:usage` (read-only, needs the deploy env file: skill `deploying-bot-2ch`, step 2) prints the rows production reads and writes per day and the rows per run of the top statements: compare before and after the migration is live (`--since <time>` leaves out what ran earlier). `apps/web/test/workers/rows-read.workers.test.ts` limits the rows of the heavy reads.

Display the generated SQL to the user for review.

## Step 4: Verify Consistency

```bash
pnpm typecheck
pnpm exec vitest run tests/migration-order.test.ts   # the marker of item 8; --changed does not select it
```

Ensure the migration is consistent with TypeScript types.

## Step 5: Summary

Report:

- Migration file path and name
- Tables/columns affected
- Any destructive operations or table rebuilds (highlight with warning)

$ARGUMENTS

If `--generate-only` is specified: Stop here, do not apply.

Otherwise, apply to the **local** D1 only:

```bash
pnpm -C apps/web exec cf d1 migrations apply 00000000-0000-4000-8000-000000000000 --local --dir src/db/migrations
```

- Without `--local` the command changes the production D1. Never leave it out here: production migrations go through the deploy skills (`deploying-bot-2ch`, or `setup` for another account).
- The Workers tests (`pnpm test:workers`) start from an empty D1: the test setup must apply the migrations (`readD1Migrations(migrationsDir)` in the vitest config, `applyD1Migrations(env.DB, env.TEST_MIGRATIONS)` in the setup file). A new migration is picked up there automatically; re-run those tests.
