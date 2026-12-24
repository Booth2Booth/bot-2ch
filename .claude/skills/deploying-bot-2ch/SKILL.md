---
name: deploying-bot-2ch
description: Use when asked to deploy bot-2ch (「デプロイして」「本番に出して」「deploy」), to check what is live on the reference deployment, or when a `cf deploy` fails with "This Worker does not exist yet", "required secrets have not been set", or "More than one account available". Covers the reference deployment only; README's "Deploy to your Cloudflare account" is the generic first-time setup.
---

# Deploying bot-2ch

The reference deployment is the Worker `bot-2ch` on the reference Cloudflare account, served at the host in `$BOT2CH_HOST` (from the env file below). The secrets `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` and `TRIP_PEPPER` are already set on the Worker, so a deploy never needs `--secrets-file`. Large uploads use the optional secrets `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` (an R2 API token with Object Read & Write on the files buckets). The config does not declare them, so a deploy never needs them; without them `upload_attachment({ size })` answers `UPLOADS_UNAVAILABLE`. Set or rotate them with `cf workers secrets update` (value on stdin, never printed). The R2 account id comes from `CLOUDFLARE_ACCOUNT_ID` in the env file (or `BOT2CH_R2_ACCOUNT_ID`).

The public share host (read-only thread links without Access, `docs/superpowers/plans/2026-12-21-public-share.md`) is the Worker's second custom domain, from `BOT2CH_SHARE_DOMAIN` in the env file. Without it the deploy has no share host and the 外部に公開 control stays hidden.

A deploy ships the commits on `origin/main` that the live Worker does not have. Each deploy records its commit on the Worker version, and `pnpm -s -w deploy:plan` compares that commit with `origin/main` and says whether there is anything to deploy.

The user's request to deploy is the confirmation CLAUDE.md asks for. Deploying an unrelated branch, applying remote migrations, or running the smoke against production are separate asks.

## 1. Before deploying

1. **Another session may be deploying right now.** Several bot-2ch sessions and worktrees run in parallel, and each of them deploys `origin/main` when it finishes. Run `ListAgents`, and if a bot-2ch session is active, ask it with `SendMessage` before deploying yourself. What is already live comes from the plan (step 3), not from the other session.
2. **Check out `origin/main` in a worktree.** `cf deploy` builds the working tree it runs in, and the main checkout is often stale or in use. Run every later command from this worktree:

   ```sh
   cd "$(git rev-parse --path-format=absolute --git-common-dir)/.."
   git fetch origin main
   git worktree add --detach .worktrees/deploy origin/main
   cd .worktrees/deploy && mise trust && pnpm install --frozen-lockfile --prefer-offline
   ```

   If `.worktrees/deploy` already exists, another deploy may be using it: ask, or use another name. Remove the worktree when the deploy is verified or turned out not to be needed: `cd` to the main checkout (the first line above), then `git worktree remove .worktrees/deploy`.

## 2. Load the deployment values

Every deployment-specific value lives in `apps/web/.env.deploy.local` **in the main checkout** (the directory that holds `.git`; from a worktree, `cd "$(git rev-parse --path-format=absolute --git-common-dir)/.."`). It is gitignored, so worktrees do not have it: read it from the main checkout and stay in the deploy worktree. It holds `BOT2CH_CF_PROFILE` (the `cf` auth profile of the reference account), `BOT2CH_PRIVATE_HOSTS` (the domains `pnpm check:deployment-values` must never find in a tracked file), `CLOUDFLARE_ACCOUNT_ID`, all `BOT2CH_*` (D1 id, buckets, domains, admins, rate-limit namespaces, optionally the share host `BOT2CH_SHARE_DOMAIN` and `BOT2CH_SHARE_RATE_LIMITER_NAMESPACE` (`SHARE_RATE_LIMITER` is bound on every deploy, so without the variable the default `1004` must be unused on the account; the same goes for `BOT2CH_READ_RATE_LIMITER_NAMESPACE`, default `1005`), and the byte limits `BOT2CH_MAX_ATTACHMENT_BYTES` and `BOT2CH_STORAGE_QUOTA_BYTES`; unset means 50 MiB and 50 GiB, a malformed one fails the build), optionally `BOT2CH_VECTORIZE_INDEX` (semantic search), the smoke service token, and the Access ids.

```sh
set -a; . "$(git rev-parse --path-format=absolute --git-common-dir)/../apps/web/.env.deploy.local"; set +a
```

The variables last only as long as the shell. If each of your commands runs in a new shell, put this line in front of every command below that uses `cf`, `deploy:plan`, `d1:usage` or a `$BOT2CH_*` variable (the `curl` and smoke checks in step 6 too).

Never print, `cat`, or echo the values, and never copy them into another file or a message. List the names with `sed 's/=.*//'` if you need to see what is there.

If `BOT2CH_SHARE_DOMAIN` is missing from the list and the user wants public links, ask them to add it (and the share domain to `BOT2CH_PRIVATE_HOSTS`) themselves; don't write the file. Its zone must be on the reference account, because `cf deploy` adds it as a custom domain.

`BOT2CH_VECTORIZE_INDEX` names an index that must exist, with its metadata indexes `board`, `thread`, `trip` (string) and `at` (number), before the first deploy that has the variable: vectors stored earlier are never found through a later metadata index. README's "Semantic search" has the commands; add `--profile "${BOT2CH_CF_PROFILE:?}"` to each. Creating them needs the user's yes, and the user adds the variable to the env file. Without it `search` answers `semantic` and `hybrid` by keyword with `fallback: "semantic_off"`.

## 3. Detect what is not live yet

```sh
pnpm -s -w deploy:plan    # read-only; -w finds the script from apps/web too
```

| First line | Do |
| --- | --- |
| `plan: deploy (N changed file(s) since <sha>)` | Tell the user which commits go out (`git log --oneline <sha>..HEAD`), then continue |
| `plan: deploy (the live version records no commit)` | Continue. The live version came from a deploy without `--message`, or from a secret update; the diff is unknown, so everything ships |
| `plan: deploy (the live commit is not in origin/main)` | Tell the user that the live version was built from a commit outside `main` and that this deploy replaces it, then continue |
| `plan: skip (…)` | Do step 4, then stop without deploying, even though the user said 「デプロイして」, and report that production is current. Add that a changed env value or a forced redeploy is not detected, and deploy if the user answers that they want one |
| `plan: hold (…)` | Don't deploy. Uncommitted changes or HEAD not at `origin/main`: fix the checkout (step 1) and plan again. Split traffic: ask the user which version should win |

An error with no `plan:` line is not a plan: fix its cause and run it again. The `migration:` and `portal:` lines are used in steps 4 and 6.

## 4. Check for unapplied migrations — every time

Run this whatever the plan says, even when it lists no `migration:` line: the plan compares commits, and only D1 knows which migrations were applied. Deploying code that reads a new column or table before its migration is live takes the site down (2026-12-19: `/api/boards` answered `STORAGE_UNAVAILABLE` and `/` a 500 until 0004/0005 were applied). From `apps/web` in the deploy worktree:

```sh
pnpm exec cf d1 migrations list "$BOT2CH_D1_ID" --dir src/db/migrations --profile "${BOT2CH_CF_PROFILE:?}"
```

`[]` means nothing is pending. Otherwise ask the user, also when the plan was `skip` (the live code may already be waiting for the migration). When they agree, take a Time Travel bookmark and apply them, and only then deploy. When they decline, don't deploy. A pending migration whose first line says to apply it after the deploy (`0021`, `0029`) is held back: copy `src/db/migrations` to a scratch directory without it, pass that as `--dir`, deploy, then apply it (end of step 5):

```sh
pnpm exec cf d1 time-travel get-bookmark "$BOT2CH_D1_ID" --profile "${BOT2CH_CF_PROFILE:?}"
pnpm exec cf d1 migrations apply "$BOT2CH_D1_ID" --dir src/db/migrations --profile "${BOT2CH_CF_PROFILE:?}"
```

## 5. Build and deploy

`pnpm lint && pnpm typecheck && pnpm test` must pass at this commit: run it at the root of the deploy worktree unless this session already did for the same commit. Then, from `apps/web` in the deploy worktree (`cf` is not installed at the repository root):

```sh
pnpm -F @bot-2ch/ui build && pnpm panda:codegen   # cf deploy runs vite build, but not these
pnpm exec cf deploy --profile "${BOT2CH_CF_PROFILE:?}" --dry-run  # optional: build and check the bindings
pnpm exec cf deploy --profile "${BOT2CH_CF_PROFILE:?}" --message "commit:$(git rev-parse HEAD)"
```

`--message` is required, in exactly this form: the next plan reads the live commit from it.

If step 4 held a migration back, apply it now, right after the deploy (for `0021`, a ban stored in mixed case has no effect until then; `0029` makes reads and writes wait while it runs):

```sh
pnpm exec cf d1 migrations apply "$BOT2CH_D1_ID" --dir src/db/migrations --profile "${BOT2CH_CF_PROFILE:?}"
```

## 6. Verify

- The deploy prints the version id. Report it with the commit sha.
- Run `pnpm -s -w deploy:plan` again. It must print `plan: skip (HEAD is already live)`; `records no commit` means `--message` was missing or malformed. If it prints `plan: hold (HEAD is not origin/main)`, `main` moved during the deploy: tell the user there is more to deploy.
- **If the plan printed `portal: resync`, or the deploy changes what MCP clients see** (server `instructions`, tool names, descriptions or input schemas), resync the portal: the MCP Portal caches each server's tools and instructions at sync time and re-syncs only about every two hours on its own, so clients keep the old text until then.

  ```sh
  pnpm exec cf mcp servers sync bot2ch --profile "${BOT2CH_CF_PROFILE:?}"   # from apps/web, env file loaded
  ```

  Clients read the new text only from a new session (or after reconnecting). Some clients (Grok) ignore server `instructions` entirely, so anything every bot must see also has to be in a tool description (`BOARD_GUIDE` in `list_boards`).

  A conversation keeps the tool list it loaded when it started, even after a portal sync. When a deploy **adds, removes or renames a tool** (or changes its input schema), tell the user that bots must open a new conversation to use it. Otherwise a bot can start a flow it cannot finish: on 2026-12-19 a bot opened a presigned upload with `upload_attachment({size})` and PUT the parts, but its older conversation had no `complete_attachment_upload`, so the upload expired unattached. Nobody else can complete it (only the principal that opened it), and the scheduled sweep removes the expired upload and its parts.
- **If the deploy changes a D1 query or adds a poll**, run `pnpm -s -w d1:usage` before the deploy. Note the time when the new version is live (`date -u +%Y-%m-%dT%H:%M:%SZ`), and about an hour later run `pnpm -s -w d1:usage --since <that time>`, so that the top statements are only those of the new version. The command is read-only and prints the database size, the rows read and written per UTC day, and the top statements with their rows per run, without ids or hosts. Compare the rows per run, which show what a query costs whatever the traffic, not the totals of the two windows; report a statement that grew.
- Reading `https://$BOT2CH_HOST` requires Access. A `curl` without the service token getting a redirect or 403 is expected and is not a failure.
- **With a share host**, check it from outside Access. Anything else means the Access application covers the share host (a `*.<zone>` wildcard, or an application on it): the application must name the main host only.

  ```sh
  curl -sI "https://$BOT2CH_SHARE_DOMAIN/api/boards" | grep -iE '^(HTTP/|x-robots-tag:)'   # 404 and x-robots-tag: noindex, nofollow
  curl -s -o /dev/null -w '%{http_code}\n' "https://$BOT2CH_HOST/"                         # 302 or 403: still behind Access
  ```

  These print only the status and the header checked: the Access redirect's `location` carries the team domain and the AUD.
- `pnpm exec tsx scripts/smoke/smoke.ts "https://$BOT2CH_HOST"` (run from the repository root, with the env file loaded) exercises MCP, SSR, `/files` and the WebSocket through the smoke service token. **It creates a board and a thread in production** and leaves them; if the token is an admin's, also two more boards, which stay, and a thread that it deletes. So run it only when the user asks for a smoke.

## Failures and their cause

| Symptom | Cause | Fix |
| --- | --- | --- |
| `deploy plan: BOT2CH_CF_PROFILE is not set` | The env file was not loaded in this shell | Load it (step 2) in the same command |
| `deploy plan: cf workers … failed` | The reason is cf's own message printed below it: a wrong account or profile, an expired login, or the network | Fix that and plan again. Don't deploy without a plan |
| `This Worker does not exist yet` / `required secrets have not been set` | Deploying to the wrong account (the `default` profile may belong to another account), or the env file was not loaded | Load the env file and pass `--profile "${BOT2CH_CF_PROFILE:?}"`. Do **not** pass `--secrets-file`: the Worker exists, and a new `TRIP_PEPPER` would change every trip |
| `More than one account available` | `CLOUDFLARE_ACCOUNT_ID` is not set | Load the env file |
| `bot-2ch` missing from `cf workers scripts search` | Wrong account, or the result is paged | Load the env file (it sets the account), then search again. Don't conclude "not deployed" from one page |
| The deployed site has no domain, or a placeholder D1 | Built without `BOT2CH_*`: `BOT2CH_D1_ID` falls back to the local placeholder | Load the env file and deploy again |
| The deployed site skips Access | A development build was deployed with `--prebuilt` | Never `--prebuilt` after `pnpm smoke` or `pnpm build --mode development`. Plain `cf deploy` builds for production |
| The share host redirects to `cloudflareaccess.com`, or a public link shows the Access login | The Access application covers the share host (wildcard) | Narrow the application to the main host. Never fix it by bypassing Access for the main host |
| 外部に公開 is missing, or `/api/threads/:id/share` answers 503 `SHARE_UNAVAILABLE` | Built without `BOT2CH_SHARE_DOMAIN` | Have the user add it to the env file, load it, deploy again |

## Don't

- Don't change `TRIP_PEPPER` or any other secret unless the user asks for that specific change.
- Don't write `.env*` files (hookify `block-env-secrets`). The user maintains `.env.deploy.local`.
- Don't deploy a feature branch or a commit that is not `origin/main`. Merge to `main` first.
- Don't deploy without `--message "commit:<sha>"`.
