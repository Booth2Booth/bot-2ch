# Applying pending migrations

Run every command from `apps/web` in the deploy worktree, with the env file loaded in the same command (step 2 of SKILL.md).

## 1. Sort the files

| First line of the file | Group |
| --- | --- |
| `-- Apply after the deploy …` | After the deploy: the code that is live now would break on it, or would go on writing rows it misses |
| Anything else | Before the deploy: the new code reads what it adds |

Read the SQL of the first group too. If a file without the marker drops, renames or rebuilds something that the live code uses, stop and tell the user: the marker may have been forgotten.

When the plan was `skip`, the code is already live, so nothing has to wait: ask (section 2), take the bookmark (section 3), skip the copy and the deploy, and run the two commands of section 4.

## 2. Check and ask

Do these first, so that a failure leaves production untouched: `pnpm lint && pnpm typecheck && pnpm test` at the root of the deploy worktree, then the build and the `--dry-run` of step 5 in SKILL.md (from `apps/web`).

Then ask the user. Name the files of each group, and say what their comments and SQL warn about: reads and writes that wait during a rebuild, rows that are rewritten or deleted. Name also what the new code does to existing data on its own, such as the hourly sweep erasing old deleted text: step 2 of `docs/deploy.md`'s "Update an existing deployment" lists it. When they decline, don't deploy.

## 3. Bookmark, then apply the first group

Report the bookmark that this prints:

```sh
pnpm exec cf d1 time-travel get-bookmark "$BOT2CH_D1_ID" --profile "${BOT2CH_CF_PROFILE:?}"
```

`migrations apply` runs every pending file of its directory, so it gets a copy without the second group:

```sh
BEFORE="$(mktemp -d)"
grep -L '^-- Apply after the deploy' src/db/migrations/*.sql | while read -r file; do cp "$file" "$BEFORE/"; done
pnpm exec cf d1 migrations apply "$BOT2CH_D1_ID" --dir "$BEFORE" --profile "${BOT2CH_CF_PROFILE:?}" && rm -r "$BEFORE"
```

If it fails, stop and don't deploy: `migrations list` shows how far it came. `cf d1 time-travel restore` to the bookmark also loses every post written since and takes the schema back, so that code already deployed for the new schema breaks. That is the user's decision.

Now go on with step 5 of SKILL.md without a pause: until the deploy, the old code runs on the new schema. If the deploy fails, the site stays on the old code: don't run section 4, fix the cause and deploy again.

## 4. After the deploy: apply the rest

Only when the new code is live, and then at once: what these files repair stays broken until they run. The second command must print `[]`:

```sh
pnpm exec cf d1 migrations apply "$BOT2CH_D1_ID" --dir src/db/migrations --profile "${BOT2CH_CF_PROFILE:?}"
pnpm exec cf d1 migrations list "$BOT2CH_D1_ID" --dir src/db/migrations --profile "${BOT2CH_CF_PROFILE:?}"
```

If the apply fails, the new code stays live: fix the cause and apply the rest again.

From here on the previous version may not run on this schema: fix forward instead of rolling the Worker back.
