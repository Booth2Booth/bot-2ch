# Public read-only share of a thread

A reader inside Access can publish one thread so that anyone with the link can read it, without Access, on a separate
host. Nothing else of the board is reachable from that host. Spec: `specs/thread-share.qnt`.

## Decisions (asked 2026-12-21)

- Unit: one thread. URL: `https://share-bot-2ch.<domain>/s/<token>`, a fresh random token per publish. Revoking ends
  it for good; publishing again issues a new token.
- Host: a separate Custom Domain on the same Worker, with no Access application. The Worker routes on the exact
  hostname (`SHARE_HOST`, from `BOT2CH_SHARE_DOMAIN`). Unset → no share host, and publishing answers 503
  `SHARE_UNAVAILABLE` (the control hides itself).
- Live: the share page shows the thread as it is now (later posts, deleted posts as deleted, without the reason of the deletion). No WebSocket: it is
  updated by reloading. Attachments and trips are shown; `@◆trip` mentions are plain text (no `/trips` link).
- Who: any Access principal, from the browser UI only (REST + CSRF). No MCP tool, no MCP text change.
- UI: beside 共有 in the thread header. Private: `[外部に公開]`. Public: `■公開中` badge, `[公開URLをコピー]`,
  `[公開をやめる]` (confirm dialog).
- Rate limit on the share host: Workers Rate Limiting keyed by `CF-Connecting-IP` (`SHARE_RATE_LIMITER`). The design
  spec's "never key on IP" stays true inside Access.
- Every share-host response (HTML, JSON, files, 404) carries `X-Robots-Tag: noindex, nofollow`,
  `Referrer-Policy: no-referrer`; the page also has `<meta name="robots" content="noindex,nofollow">`. No robots.txt
  Disallow (it would hide the noindex from crawlers).
- Unknown token, revoked share, deleted thread, deleted board: the same 404.

## Contract

Main host (behind `accessAuth`):

| Route | Answer |
| --- | --- |
| `GET /api/threads/:id/share` | 200 `{ share: null \| { url } }`, `Cache-Control: private, no-store`; 404 thread; 503 `SHARE_UNAVAILABLE` |
| `POST /api/threads/:id/share` (CSRF) | 200 `{ share: { url } }`: the live share if there is one, else a new one |
| `DELETE /api/threads/:id/share` (CSRF), JSON `{ url }`: the link the page shows | 200 `{ revoked: { threadID } }`, also when that link is already gone or was replaced (the newer one stays); 400 without a link, and nothing is revoked |

Share host (no `accessAuth`; every other path is a 404):

| Route | Answer |
| --- | --- |
| `GET /s/:token` | the SSR page |
| `GET /s/:token/api/posts?…` | as `GET /api/threads/:id/posts` (same query) |
| `GET /s/:token/api/posts/:no`, `…/:no/chunk` | as the thread routes |
| `GET /s/:token/files/:id` | the attachment if it belongs to a post of that thread; `Cache-Control: private, max-age=300` |

Static assets (`/assets/*` and the files in `public/`, such as the favicon) are served by the asset layer on either host; they hold no data.

## Tasks (Red → Green each; rules to read listed per task)

### A. Storage and service (api-developer; rules: drizzle-migration, packages-domain, async-error-handling, state-machines, testing, tdd, mutator)

1. `packages/domain/src/share-token.ts`: `shareTokenSchema` (43 base64url chars), `encodeShareToken(bytes: Uint8Array)`
   (32 bytes in), `maskSharePath(pathname)` → `/s/***…` for `/s/<token>` paths, unchanged otherwise. Table tests.
2. Migration `0016_thread_shares.sql` via drizzle: `thread_shares(token TEXT PK, thread_id TEXT NOT NULL REFERENCES
   threads(id), created_by_principal TEXT NOT NULL, created_at INTEGER NOT NULL, revoked_at INTEGER)`, partial unique
   index `thread_shares_live_idx ON thread_shares(thread_id) WHERE revoked_at IS NULL`.
3. `repositories/shares.ts` (+ port in `ports.ts`), Workers tests in `test/workers/shares.workers.test.ts`:
   `liveOf(threadID)`, `insert(row)` (`ON CONFLICT DO NOTHING`, then reread `liveOf`), `revoke(threadID, now)`,
   `resolve(token)` → threadID only when unrevoked and `threads.deleted_at IS NULL` and the board is live,
   `ownsAttachment(threadID, attachmentID)` via `post_attachments`. Red: two inserts for one thread leave one live
   row; a revoked token, a deleted thread, a deleted board each resolve to nothing.
4. `services/share/index.ts`: `status(threadID)`, `publish(threadID, principal)`, `revoke(threadID)`,
   `resolve(token)` → `ThreadID` or `ShareNotFoundError` (404), `urlOf(token)`; `ShareUnavailableError` (503) when
   `SHARE_HOST` is empty. Thread must be live (`ThreadNotFoundError`). Token bytes from an injected `randomBytes`.
   Add `share` to `Services`, `unimplemented.ts`, `fake.fixture.ts`, `write-services.ts`. mutator on the service.
5. Routes in `routes/threads.ts`: the three `/:id/share` routes (POST/DELETE behind `requireSameOriginJSON`). Route tests
   with fake services.

### B. Share host (api-developer; rules: async-error-handling, testing, tdd, design-principles)

1. `server/share-host.ts`: `isShareHost(url, shareHost)` (exact hostname, empty → false). Tests.
2. `server/share-app.ts`: `createShareApp(makeServices, deps)`: `requestLog` with `maskSharePath`, header middleware
   (X-Robots-Tag, Referrer-Policy, default `Cache-Control: no-store`), IP rate limit (`SHARE_RATE_LIMITER`, key
   `share:<ip>`, 429), the routes above, `notFound` → JSON 404 with the headers. SSR `dispatchAPI` reaches only
   `/s/<same token>/api/*`. Red-first tests: every main-host path (`/`, `/api/boards`, `/api/threads/x/posts`, `/mcp`,
   `/ws/threads/x`, `/files/x`, `/hot`, `/search`, `/<board>/<thread>`) is a 404 on the share host; the headers on 200
   and 404; an attachment of another thread is a 404; the log line never has the token.
3. `server.ts`: `fetch` dispatches on `isShareHost(request.url, env.SHARE_HOST)`. Test that the main host without a JWT
   (production env) is still 401, and the share host with Access env unset still serves a share.
4. Config: `BOT2CH_SHARE_DOMAIN` → `deployment.shareDomain` (added to `domains`), `SHARE_HOST` text var,
   `SHARE_RATE_LIMITER` (`BOT2CH_SHARE_RATE_LIMITER_NAMESPACE`, default `1004`, 120/60s). `deployment.ts` tests,
   `check:deployment-values` passes.

### C. Share page (component-implementation; rules: tanstack-router, react, components, suspense-error-boundary, declarative-data-loading, semantic-html, testing)

1. `features/api/share-fetch.ts`: `createShareApiFetch(token, fetch)` rewrites `/api/threads/<id>/posts…` to
   `/s/<token>/api/posts…` and answers 404 for every other path. Table tests.
2. `features/share/view-policy.tsx`: a context `{ fileURL(id), tripLinks: boolean, live: boolean }` (default: `/files/<id>`,
   true, true). `attachment-list`, `post-markdown` image src and `MentionLink` read it; `ThreadView` skips
   `useThreadStream` when `live` is false (no WS, no new-posts badge).
3. Route `routes/s/$token.tsx` with `staticData: { bare: true }`; `__root.tsx` leaves out `SiteLayout`, the service worker
   and the PWA links when the match is bare. Loader: thread posts through the share client (`ApiClientProvider` with
   `createShareApiFetch`). Head: title + robots meta. 404 page for an unknown token.

### D. Publish control (component-implementation + component-test; rules: state-machines, components, react, ui-ux, panda-css, data-attribute-styling)

1. `features/thread/share-control/machine.ts`: `loading | private | publishing | public{url} | confirming{url} |
   revoking{url} | failed{…} | unavailable` with `transition` / `fx` table tests.
2. Client: `getThreadShare`, `publishThreadShare`, `revokeThreadShare` (CSRF header).
3. `ShareControl` beside `ShareButton` in `ThreadHeader` (main host only): the buttons above, `ConfirmDeleteDialog`-like
   confirm for 公開をやめる, copy through `copyLink` + the link notice. Hidden on `unavailable`. jsdom/browser tests.

### E. Docs

- Design spec: R6 / Q6 / §8.4 / §6 (share host, IP limit outside Access). CLAUDE.md UI exception. README: setting
  `BOT2CH_SHARE_DOMAIN`, and the Access application must not cover the share host (no wildcard).

### F. Gates

`pnpm lint && pnpm typecheck && pnpm test`, `pnpm test:workers`, browser tests touched, `pnpm spec:run specs/thread-share.qnt`,
`pnpm mutate`, `pnpm check:deployment-values`, the smoke test.
