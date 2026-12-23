# The list of published threads

A published thread is only marked on its own page, so a reader who forgets which one it was cannot find it again.
`/shared` lists every thread that has a live public link. Builds on `2026-12-21-public-share.md`.

## Decisions (asked 2026-12-23)

- Where: its own page `/shared`, opened from a globe icon in the site header. Not on the top page (a third phone tab,
  and other pages would have to go back to the top first).
- Each row: the title (links to the thread), `/board/`, when it was published, 公開URLをコピー, 公開をやめる (the thread
  page's confirm dialog, which here also names the thread). Not a list that only links to the threads.
- Every live link, whoever published it: any reader can already see and revoke any thread's link. Who published it is
  never returned (it is an email address).
- Newest publication first. A revoked link and one whose thread or board is deleted are not listed: the list holds
  exactly the tokens the share host resolves.
- Inside Access only. The share host answers 404 for `/shared` and `/api/shares`. REST only, no MCP tool.
- At most 200 rows; past that the page says that only the newest 200 are shown.
- Without a share host the header link still shows and the page says that public links are not set up here (no probe on
  every page).
- No migration: the partial unique index `thread_shares_live_idx` already holds only the unrevoked rows.

## Contract

`GET /api/shares` (behind `accessAuth`): 200 `{ shares: [{ threadID, board, title, url, publishedAt }], truncated }`,
`Cache-Control: private, no-store`; 503 `SHARE_UNAVAILABLE` without a share host.

## Tasks (Red → Green each; wiring tests are seen failing first)

### A. Server (api-developer; rules: packages-domain, async-error-handling, testing, tdd, mutator, function-style, naming)

1. `RESERVED_SLUGS` gains `shared` (`packages/domain/src/schemas.ts`; pinned in two places in `schemas.test.ts`).
2. `specs/thread-share.qnt`: `listed`, the invariant `listedIffResolves` (in `safety`), and a bug instance whose list
   ignores deletion. Add its command to the header and wherever the spec runs are registered.
3. `ShareRepository.list(limit)`: the join and conditions of `resolve`, `ORDER BY created_at DESC, thread_id DESC`.
   Share the condition with `resolve` instead of writing it twice. Workers tests: order, limit, and none of a revoked
   share, a deleted thread, a deleted board; a republished thread is listed once with its new token.
4. `ShareService.list()`: `ShareUnavailableError` before any read without a host; asks for 201 rows and answers the first
   200 with `truncated`. Tests at 200 and 201 rows. `unimplemented.ts` and the fakes follow.
5. `routes/shares.ts` mounted at `/api/shares` in `app.ts`. Route tests: 200 with the header, 503, 401 without a JWT.
6. `share-app.test.ts`: `/shared` and `/api/shares` join the paths that are a 404 on the share host.

### B. Page (component-implementation; rules: components, react, tanstack-router, declarative-data-loading, suspense-error-boundary, semantic-html, panda-css, ui-ux, state-machines, testing)

1. `features/api`: `getShares` and `sharesQueryOptions` (key `['shares']`, always stale, no retry on `SHARE_UNAVAILABLE`).
   Without a share host the query answers a value the page branches on, not an error screen with a retry button.
2. `share-control`: `createShareControl(deps, initial)` may start at `public{url}`, a resting state that ignores `mounted`
   and `focused`, so a row sends no status request. `machine.ts` does not change. Export the copy button and the revoke
   dialog for the row; the dialog takes an optional thread title. The row's buttons are described by its title.
3. `features/share/shared-list`: the list, its skeleton, the empty text (say how to publish: 外部に公開 in a thread's
   header), the no-share-host text and the truncated note. Rows are keyed by `url`, inside a `LinkNoticeProvider`.
   After a revoke: cancel reads in flight, drop the row from the cache, invalidate. Never show 外部に公開 in a row.
   When the row that had focus is gone, focus moves to the list's section (`tabIndex={-1}`), which stays when empty.
4. `routes/shared.tsx` (`公開中のスレ | bot-2ch`) with a prefetching loader; the globe link in `SiteHeader`.
5. Tests: jsdom for every state and the requests sent (one list read, no status read per row); browser mode for a 360 px
   row, the focus after a revoke, and the header at 390 px.

### C. Docs

CLAUDE.md UI exception, design spec §8.4 and the UI section, README's public link paragraph.

### D. Gates

`pnpm lint && pnpm typecheck && pnpm test`, Workers tests, browser tests touched, the quint runs, `pnpm mutate`,
`pnpm check:deployment-values`, the smoke test; then look at the page in a browser.
