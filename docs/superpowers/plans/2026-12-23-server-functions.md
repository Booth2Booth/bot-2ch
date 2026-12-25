# UI reads and writes through server functions: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The board's pages reach `services` through TanStack Start server functions, and the hand-written `/api/*` routes go away.

**Architecture:** The page request hands `{ services, principal, spendSearch }` to Start as request context. Thin `createServerFn` wrappers pass it to plain handler functions that call `services`. Components keep `useApiClient()`, but `ApiClient` becomes an interface with two implementations: server functions (main host) and `fetch` to `/s/<token>/api/posts` (share host).

**Tech Stack:** TanStack Start (`@tanstack/react-start` 1.170, `start-server-core` 1.169.46), Hono, neverthrow, zod, vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-bot-2ch-design.md` §3.1, §3.2, §8.4, §9. Task 5 updates it.

## Decisions

- **Scope (chosen by the user): the main host only.** `/mcp`, `/ws`, `/files` and everything under `/s/<token>` on the share host stay as they are.
- **Start (chosen by the user): after the branches in flight are merged**: UI and json-render, the thread view, notifications and memory, and the published threads list (`claude/public-threads-list-de4f08`, plan `2026-12-23-shared-threads-list.md`), which adds `GET /api/shares`. They touch the same files. Re-read the Files lists against `main` first.
- **Two releases, and the retired paths answer 410.** Release 1 (Tasks 1-4) moves the UI and keeps `/api/*`. Release 2 (Task 5) deletes the routes. A tab opened before a deploy keeps its old bundle, and `goneOn404` (`realtime/use-thread-stream.ts`) reads a 404 as a deleted thread and says so. A 410 is an ordinary failure to that bundle: it retries and shows no notice.
- **Failures are values on the wire**: `{ ok: false, status, code }`. A class does not survive serialization, so `instanceof ApiError` would fail in the browser. The client turns the value back into an `ApiError`.
- **Input is checked in the handler, not by `.validator()`.** A failing validator throws a plain `Error` with the issues as text. The handler's `safeParse` keeps today's `400 VALIDATION_FAILED`. The wrapper's validator only types the input: `.validator((input: X) => input)`.
- **What never became an `Answer` is never a 404.** JSON that Start did not serialize (the Access 401, the share host's 404) makes the call reject with its `error` *string*; the CSRF 403 and an unknown function ID reject with an `Error`. `serverClient` passes an `Error` through and turns anything else into `ApiError(500, 'UNKNOWN')`. 500, because `push/run.ts` treats a status under 500 as a definite refusal.
- **No `setResponseStatus`.** During SSR it would change the page's own status: a 429 in one block of `/` would make the page a 429. Failed calls therefore answer HTTP 200, and Task 1 logs their code.
- **CSRF: Start's default middleware replaces `requireSameOriginJSON`.** Without a `src/start.ts` it covers every server function: `Sec-Fetch-Site` must be `same-origin`, else `Origin`, else `Referer`; none of them is a 403. Do not add `src/start.ts`: that turns the default off.
- **Function IDs are the function names** (`serverFns.generateFunctionId`, marked experimental). The default is `sha256(file--name)`, which is stable but makes the request log unreadable and the smoke unable to call one.

### Alternatives

| Option | Why not |
| --- | --- |
| Loaders call `services` directly | Loaders also run in the browser on navigation |
| Keep `/api/*`, delete only the unused routes | Works; the user chose to close the UI over `services` |
| Move the share host too | Its limit is a URL prefix outside Access; per-function token checks are easier to get wrong |

## Global Constraints

- Every server function runs behind `accessAuth`: `/_serverFn/*` reaches Start only through `createApp`'s pages route.
- The share host never answers `/_serverFn/*`, and its SSR never holds `services`.
- Writes take the verified `principal` from the context, never from input.
- The context also carries `reader` (`c.get('reader')`, `human` or `bot`), and every handler that returns posts passes them through `postFor(post, reader)`, as `routes/threads.ts` does. Without it a bot reads the masked attachments (`docs/superpowers/specs/2026-12-25-masked-attachments-design.md`). In-process calls during SSR take the reader of the page request. Move the tests of `routes/threads.ts` that cover it along with the handlers.
- `/_serverFn/*` answers carry `Cache-Control: private, no-store`.
- Acronyms stay upper case in our identifiers; `ApiClient`, `ApiError` and `ApiFetch` keep their existing names.
- Rules to read before any task: `function-style`, `typescript`, `naming`, `acronym-casing`, `no-barrel`, `colocation`, `testing`, `tdd`, `async-error-handling`. `ApiClient` is a contract, so it is an `interface` (`typescript`).
- No `as any`, no barrel files, no change to `paths` in any tsconfig.
- Finish each task with `pnpm lint && pnpm typecheck && pnpm test`. Commit only with the user's approval.

## Review Focus

- A tab left open across release 1 or 2: it must not claim that a live thread was deleted (Task 5 Step 2: 410, never 404).
- A server function called on the share host: 404, and no service runs (Task 1).
- `/` with one block rate limited: page 200, only that block shows its error (Task 4).
- A deleted thread or board read in the browser after hydration: the deleted notice, not the generic error, and no retry (Task 2).
- An Access session that expired while the page is open: a generic failure, never the deleted notice (Task 4).
- `/search?q=` over the limit, by SSR and by navigation: `RATE_LIMITED` both ways, one search spent per read (Task 2).

## File Structure

| File (under `apps/web/src/`) | Responsibility |
| --- | --- |
| `server/page/context.ts` (new) | `StartContext`, `BoardContext`, `requireBoard` |
| `server/page/answer.ts` (new) | `Answer<T>`, `toAnswer` |
| `server/page/inputs.ts` (new) | The zod input of each handler |
| `server/page/reads.ts`, `server/page/writes.ts` (new) | Handlers: `(context, input) => Promise<Answer<T>>`, no Start import |
| `features/api/board.functions.ts` (new) | `createServerFn` wrappers only |
| `features/api/client.ts` | `ApiClient` interface, `ApiError`, `PostsWindow`; no `hc` |
| `features/api/server-client.ts` (new) | `unwrap`, and `serverClient: ApiClient` over the wrappers |
| `features/api/client.fixture.ts` (new) | `fakeApiClient(overrides)` for tests |
| `features/share/share-client.ts` (new) | `createShareClient(token, fetch): ApiClient` |

Deleted in Task 3: `features/api/share-fetch.ts`. Deleted in Task 5: see there.

---

### Task 1: The request context and one server function, end to end

Proves the wiring in a built Worker, both over HTTP and in process during SSR, before anything moves.

**Agent:** `api-developer`. **Rules:** `tanstack-router`, `declarative-data-loading`.

**Files:**
- Create: `server/page/context.ts`, `server/page/answer.ts`, `server/page/reads.ts`, `features/api/board.functions.ts` and tests beside the first three
- Modify: `server.ts`, `server/app.ts`, `server/share-app.ts`, `features/api/server-fetch.ts`, `apps/web/vite.config.ts`, `scripts/smoke/smoke.ts`, `scripts/smoke/run.sh`, `scripts/lib/push-gate.ts` and its test, root `package.json` (dev dependency `seroval` 1.9.4, the version Start uses)
- Test: `server/app.test.ts`, `server/share-app.test.ts`

**Interfaces (produces):**

```ts
// server/page/context.ts
export type BoardContext = { readonly kind: 'board'; readonly services: Services; readonly principal: Principal | null; readonly spendSearch: () => Promise<boolean>; readonly waitUntil: (promise: Promise<unknown>) => void; readonly apiFetch: ApiFetch };
export type ShareContext = { readonly kind: 'share'; readonly apiFetch: ApiFetch };
export type StartContext = BoardContext | ShareContext;
export class NotBoardContextError extends Error {}
export const requireBoard: (context: StartContext) => BoardContext; // throws NotBoardContextError for 'share'

// server/page/answer.ts
export type Answer<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly status: number; readonly code: DomainErrorCode };
export const toAnswer: <T>(name: string, result: ResultAsync<T, DomainError>) => Promise<Answer<T>>;

// server/page/reads.ts
export const readBoard: (context: BoardContext, input: { readonly slug: string }) => Promise<Answer<Board>>;

// server/app.ts
export type RenderPage = (request: Request, context: StartContext) => Response | Promise<Response>;
```

`BoardContext.apiFetch` exists only until Task 4. `spendSearch` is `allowSearch(c.env, c.var.principal ?? undefined)`; `waitUntil` is the request's `executionCtx.waitUntil`.

- [ ] **Step 1: Write the failing tests**

```ts
// answer.test.ts
it('keeps the status and the code of a failure', async () => {
  expect(await toAnswer('getBoard', errAsync(new BoardNotFoundError(SLUG)))).toEqual({ ok: false, status: 404, code: 'BOARD_NOT_FOUND' });
});
// context.test.ts
it('refuses the share host', () => {
  expect(() => requireBoard({ kind: 'share', apiFetch })).toThrow(NotBoardContextError);
});
// reads.test.ts
it('answers a deleted board as a 404', ...);          // { ok: false, status: 404, code: 'BOARD_NOT_FOUND' }
it('answers a bad slug as VALIDATION_FAILED', ...);   // status 400, board.get not called
// app.test.ts, with a renderPage spy
it('gives a server function call the services and the verified principal', ...); // spy context: kind 'board', principal = the dev principal
it('denies a server function call without an Access token in production', ...);  // 401, spy not called
it('never lets a server function answer be cached', ...);                        // GET /_serverFn/x: cache-control 'private, no-store'
// share-app.test.ts
it.each(['GET', 'POST'])('answers %s /_serverFn/boardFn with a 404 and builds no page', ...); // spy not called; Task 2 adds a row for sharesFn
it('gives the page a context without services', ...);                            // spy context has no `services` key
// push-gate.test.ts
it.each(['apps/web/src/features/api/board.functions.ts', 'apps/web/src/router.tsx', 'apps/web/src/server.ts', 'apps/web/vite.config.ts'])('runs the smoke for %s', ...);
```

- [ ] **Step 2: Run them.** `pnpm exec vitest run apps/web/src/server/page apps/web/src/server/app.test.ts apps/web/src/server/share-app.test.ts scripts/lib/push-gate.test.ts`. Expected: FAIL (missing modules, no `services` in the context).
- [ ] **Step 3: Implement the interfaces above.** `toAnswer` logs `[page] <name> <code>` for a failure, because the request log shows 200. The `no-store` header is a Hono middleware on `/_serverFn/*` in `createApp`. `Register.server.requestContext` in `server.ts` becomes `StartContext`.
- [ ] **Step 4: Add the wrapper and the ID rule.**

```ts
// features/api/board.functions.ts
export const boardFn = createServerFn({ method: 'GET' })
  .validator((input: { readonly slug: string }) => input)
  .handler(async ({ context, data }) => readBoard(requireBoard(context), data));
// vite.config.ts
tanstackStart({ serverFns: { generateFunctionId: ({ functionName }) => functionName.replace(/_createServerFn_handler$/, '') } })
```

- [ ] **Step 5: Add `callServerFn(name, method, data)` to the smoke.** The names exist only in a build (dev IDs are encoded file paths); `run.sh` serves one. Its readiness loop polls `/api/boards`: change it to `/offline`. The call sends `x-tsr-serverfn: true`, `origin` and the Access headers, encodes with seroval's `toJSONAsync({ data })` (GET: `?payload=`, POST: JSON body) and decodes with `fromCrossJSON`. Checks: `boardFn` answers the smoke board; without `origin` it is a 403; on the share host a 404; with a forged `context: { kind: 'share', principal: 'x', services: null }` in the payload the answer is the same as without it.
- [ ] **Step 6: Run `pnpm smoke`.** Expected: all `ok`. If `context.services` is missing here, stop: the plan rests on it.
- [ ] **Step 7: Prove the in-process call.** Point `getBoard` in `client.ts` at `boardFn` without committing it, and run the smoke with a new check: the HTML of `/<board>` contains the board's title. Expected: `ok`. Revert `client.ts`, keep the check. If it fails, stop as in Step 6.
- [ ] **Step 8: Check the client bundle.** Build, then search the client assets for `SEARCH_RATE_LIMITER` and `drizzle`. Expected: no match.
- [ ] **Step 9: Commit** `feat(web): pass services to server functions through the Start context`.

### Task 2: Handlers and server functions for every UI call

**Agent:** `api-developer`. **Rules:** `mutator`.

**Files:**
- Modify: `server/page/reads.ts`, `features/api/board.functions.ts`
- Create: `server/page/writes.ts` (`server/page/inputs.ts` starts in Task 1 with the board's input)
- Test: `server/page/reads.test.ts`, `server/page/writes.test.ts`, `server/page/inputs.test.ts`

**Interfaces (produces):** each handler is `(context: BoardContext, input) => Promise<Answer<T>>`.

| Handler / wrapper | Method | Input (zod, `inputs.ts` unless named) | Service | `T` |
| --- | --- | --- | --- | --- |
| `readViewer` / `viewerFn` | GET | none | `moderation.isAdmin` | `{ admin: boolean }` |
| `readThreads` / `threadsFn` | GET | `{ board, sort, cursor? }` | `thread.list`, direction `desc` | `Page<Thread>` |
| `readPosts` / `postsFn` | GET | `{ threadID, window: PostsWindow, maxChars }` | `thread.read` | `ThreadPosts` |
| `readPost` / `postFn` | GET | `{ threadID, no }` | `post.get` | `Post` |
| `readChunk` / `chunkFn` | GET | `{ threadID, no, offset, length }` | `post.readChunk` | `PostChunk` |
| `readSearch` / `searchFn` | GET | `{ query, board? }` | `search.search`, sort `relevance` | `readonly SearchHit[]` |
| `readHot` / `hotFn` | GET | `hotThreadsInput` (domain) | `social.hot` | `HotThreads & { window; sort }` |
| `readActivity` / `activityFn` | GET | none | `social.boardActivity` | `readonly BoardActivity[]` |
| `readTripPosts` / `tripPostsFn` | GET | `{ trip, cursor? }` | `social.latest` | `LatestPosts` |
| `readTripMentions` / `tripMentionsFn` | GET | `{ trip, cursor? }` | `social.mentions` | `Mentions` |
| `readShare` / `shareFn` | GET | `{ threadID }` | `share.status` | `ShareLink \| null` |
| `readShares` / `sharesFn` | GET | none | `share.list` | `SharedThreads` |
| `readPushKey` / `pushKeyFn` | GET | none | `webPush.publicKey` | `string` |
| `deleteBoard` / `deleteBoardFn` | POST | `{ slug, reason }` | `moderation.deleteBoard` | `null` |
| `deleteThread` / `deleteThreadFn` | POST | `{ threadID, reason }` | `moderation.deleteThread` | `null` |
| `deletePost` / `deletePostFn` | POST | `{ threadID, no, reason }` | `moderation.deletePost`, then `realtime.notify` | `null` |
| `publishShare` / `publishShareFn` | POST | `{ threadID }` | `share.publish` | `ShareLink` |
| `revokeShare` / `revokeShareFn` | POST | `{ threadID }` | `share.revoke` | `null` |
| `subscribePush` / `subscribePushFn` | POST | `pushSubscriptionSchema` (domain) | `webPush.subscribe` | `null` |
| `unsubscribePush` / `unsubscribePushFn` | POST | `{ endpoint }` (1..1024 characters) | `webPush.unsubscribe` | `null` |

`deleteThread` and `deletePost` come from the thread view branch (`feat/share-copy-delete-ui`). After a successful `deletePost` the handler sends `{ kind: 'postDeleted', threadID, no }` inside `waitUntil`, as that branch's route does: without it, open pages keep showing the post.

The read handlers return what the service gives, field for field. The notifications and memory branch (`feat/mcp-notify-memory`) adds `correctedBy` to posts, chunks and search hits, and the "Corrected by" line reads it.

`threadsFn` takes no title `query`: the UI sends none, and one would have to spend a search. Schemas are strict, so a `query` is refused.

Input schemas use the JSON number schemas (`postNoSchema`, `z.int()`), not the `query*` ones. A window maps to `ReadThreadInput` like this, always with `limit: POSTS_PAGE_SIZE` (50):

| `PostsWindow` | `window` | `order` |
| --- | --- | --- |
| `head` | `{ kind: 'after' }` | `asc` |
| `tail` | `{ kind: 'tail' }` | `desc` |
| `before` | `{ kind: 'before', before }` | `desc` |
| `after` | `{ kind: 'after', after, until? }` | `asc` |

- [ ] **Step 1: Write the failing tests**, with `fakeServices`:

```ts
it.each(WINDOWS)('reads $name', ...);                       // one row per line of the window table: exact thread.read input
it('answers a deleted thread as a 404', ...);               // { ok: false, status: 404, code: 'THREAD_NOT_FOUND' }
it('spends one search and searches', ...);                  // spendSearch called once
it('answers RATE_LIMITED and does not search when over the limit', ...); // status 429, search.search not called
it('spends no search for a hot list without a query', ...); // spendSearch not called; called once with a query
it('spends no search for the posts of a trip', ...);
it.each(WRITES)('refuses $name without a principal', ...);  // status 401, the service is not called
it.each(WRITES)('passes the verified principal to $name', ...); // revokeShare: its service takes no principal, so only the 401 applies
it.each(['readPosts', 'readPost', 'readChunk', 'readSearch'])('%s keeps correctedBy', ...);
it('signals a deleted post, and answers ok when the signal fails', ...); // realtime.notify inside waitUntil
it('signals nothing when the delete is refused', ...);
it.each(BAD_INPUTS)('answers $name as VALIDATION_FAILED', ...); // unknown window kind, post 0, empty reason, a `query` for readThreads: status 400, no service call
it('answers the published threads without a share host as SHARE_UNAVAILABLE', ...); // the page switches to its explanation on this code
it('is no admin without a principal', ...);                 // readViewer: { admin: false }, isAdmin not called
```

- [ ] **Step 2: Run them.** `pnpm exec vitest run apps/web/src/server/page`. Expected: FAIL.
- [ ] **Step 3: Implement the handlers and wrappers.** The search rule is one helper, `spending(context, spends: boolean, run)`, used by `readSearch` and `readHot`. A refusal is `RateLimitedError(SEARCH_RETRY_AFTER_MS)` through `toAnswer`.
- [ ] **Step 4: Run them again.** Expected: PASS. Then run `pnpm mutate` and kill what survives in `server/page`.
- [ ] **Step 5: Commit** `feat(web): answer every UI read and write from server functions`.

### Task 3: `ApiClient` as an interface, and the share client

**Agent:** `component-implementation`. **Rules:** `declarative-data-loading`, `react`, `components`.

**Files:**
- Modify: `features/api/client.ts`, `queries.ts`, `social.ts`, `page-blocks.ts`, `router.tsx`, `features/share/share-thread.ts`, `features/share/share-page/index.tsx`, `features/realtime-port.ts`, and the callers of the old functions: `board/board-delete`, `push/notify-toggle`, `thread/share-control`, `thread/post-item`, `thread/thread-view`
- Create: `features/api/client.fixture.ts`, `features/share/share-client.ts`, `features/share/share-client.test.ts`
- Delete: `features/api/share-fetch.ts` and its test
- Test: every test that builds a client with `createApiClient(fakeFetch)` moves to `fakeApiClient`

**Interfaces (produces):**

```ts
export interface ThreadReads {
  readPosts(threadID: ThreadID, window: PostsWindow, maxChars: number): Promise<ThreadPosts>;
  getPost(threadID: ThreadID, no: PostNo): Promise<Post>;
  readChunk(threadID: ThreadID, no: PostNo, offset: number, length: number): Promise<PostChunk>;
}
export interface ApiClient extends ThreadReads {
  getBoard(slug: BoardSlug): Promise<Board>;
  listThreads(board: BoardSlug, sort: ThreadSort, cursor?: PageCursor): Promise<Page<Thread>>;
  search(query: string, board?: BoardSlug): Promise<readonly SearchHit[]>;
  getHot(params: HotParams): Promise<HotThreads & Pick<HotParams, 'window' | 'sort'>>;
  getBoardActivity(): Promise<readonly BoardActivity[]>;
  getTripPosts(trip: string, cursor?: string): Promise<LatestPosts>;
  getTripMentions(trip: string, cursor?: string): Promise<Mentions>;
  getViewer(): Promise<Viewer>;
  getThreadShare(threadID: ThreadID): Promise<ShareLink | null>;
  getShares(): Promise<SharedThreads>;
  fetchPushKey(): Promise<string>;
  deleteBoard(slug: BoardSlug, reason: string): Promise<void>;
  deleteThread(threadID: ThreadID, reason: string): Promise<void>;
  deletePost(threadID: ThreadID, no: PostNo, reason: string): Promise<void>;
  publishThreadShare(threadID: ThreadID): Promise<ShareLink>;
  revokeThreadShare(threadID: ThreadID): Promise<void>;
  registerPush(subscription: PushSubscriptionJSON): Promise<void>;
  unregisterPush(endpoint: string): Promise<void>;
}
export const fakeApiClient: (overrides?: Partial<ApiClient>) => ApiClient; // anything else rejects with ApiError(503, 'STORAGE_UNAVAILABLE')
export const createShareClient: (token: string, fetch: ApiFetch) => ApiClient;
```

In this task the router's client is still the old `hc` one, wrapped to satisfy the interface, so the change stays a refactor. Query keys do not change.

- [ ] **Step 1: Write the failing share client tests:** the four windows go to `/s/<token>/api/posts` with the queries `share-fetch` and `windowQuery` produce today (copy the expected URLs from the current tests); `getPost` and `readChunk` go to `/posts/<no>` and `/posts/<no>/chunk`; a 404 rejects with `ApiError(404, 'NOT_FOUND')`; every other method rejects with `ApiError(404, 'NOT_FOUND')` and `fetch` is not called.
- [ ] **Step 2: Run them.** Expected: FAIL (no module).
- [ ] **Step 3: Implement, then move the callers and tests.** The share client validates nothing new; it calls `fetch` directly and uses the existing `failure`.
- [ ] **Step 4: Run `pnpm typecheck && pnpm test && pnpm -F @bot-2ch/web test:browser`.** Expected: PASS.
- [ ] **Step 5: Commit** `refactor(web): make the UI's API client an interface`.

### Task 4: Switch the main host to server functions (release 1)

**Agent:** `api-developer`. **Rules:** `tanstack-router`, `declarative-data-loading`.

**Files:**
- Create: `features/api/server-client.ts`, `features/api/server-client.test.ts`
- Modify: `router.tsx`, `server/app.ts`, `server/page/context.ts`, `features/api/server-fetch.ts` and its test, `scripts/smoke/smoke.ts`, `scripts/lib/push-mode.ts` and its test

**Interfaces:** consumes the wrappers of Task 2 and `ApiClient` of Task 3; produces `serverClient: ApiClient` and `unwrap: <T>(call: Promise<Answer<T>>) => Promise<T>`.

- [ ] **Step 1: Write the failing tests**, with `./board.functions` mocked:

```ts
it('turns a 404 answer into an ApiError that is not retried', ...);        // retryUnlessFinal(false)(0, error) is false
it('passes the arguments of listThreads and getHot as data', ...);
it.each(['UNAUTHORIZED', 'NOT_FOUND'])('turns the rejected string %s into ApiError(500, UNKNOWN)', ...); // Access 401, share host 404
it('passes an Error through', ...);                                       // CSRF 403, unknown function ID, network
it('refuses a resolved value that is no Answer', ...);                    // ApiError(500, 'UNKNOWN')
// server-fetch.test.ts
it('answers every read with a JSON 404 on the board host', ...);          // apiFetchFromContext of a 'board' context
```

- [ ] **Step 2: Run them.** `pnpm exec vitest run apps/web/src/features/api`. Expected: FAIL.
- [ ] **Step 3: Implement `serverClient`** and use it in `router.tsx`. Remove `apiFetch` from `BoardContext` and `dispatchAPI` from `createApp`; the share app keeps its own. `/s/<token>` is in the shared route tree, so the board host can render it too: its fetch is the constant JSON 404 above, which shows "This link is not shared" as today.
- [ ] **Step 4: Move the smoke off `/api/*`:** share publish and revoke through `publishShareFn` / `revokeShareFn`, the VAPID check through `pushKeyFn` (`PUSH_UNAVAILABLE` or a key), the wrong-cursor check through `hotFn` (`VALIDATION_FAILED`), epoch milliseconds through `postsFn`. Add: `/` answers 200 with its board rows, a thread page contains its first post, and `/s/<unknown token>` on the board host is the not-shared page.
- [ ] **Step 5: Run `pnpm smoke` and the browser tests.** Expected: PASS.
- [ ] **Step 6: Check by hand in the built app:** navigate `/` → board → thread, load older posts, open a `>>N`, search, post through MCP and see it arrive, delete a board, a thread and a post as an admin (another open tab shows the post as deleted), publish and revoke a link, open that link on the share host. The Network panel shows `/_serverFn/<name>` and no `/api/`.
- [ ] **Step 7: Check one rate-limited block:** with `spendSearch` forced to `false` in a local build, `/hot?query=…` answers 200 and shows the block's own error.
- [ ] **Step 8: Commit** `feat(web): read and write the board through server functions`. PR, review, merge, deploy (`deploying-bot-2ch`).

### Task 5: Delete `/api/*` (release 2)

**Agent:** `api-developer`, then `rules-fmt`. **Rules:** `mutator`, `packages-domain`.

**Precondition:** release 1 has been live for at least 7 days, and the Worker's logs for the last 24 hours show no `/api/` request on the main host. `/api/updates` counts too: nothing in this repository calls it, but a bot outside it might, and that one has to move to MCP `get_updates` first. Rolling back past release 1 needs release 2 rolled back first.

**Files:**
- Delete: `server/routes/{boards,threads,search,social,push,viewer,shares}.ts` and their tests, `server/middleware/csrf.ts` and its test, `server/csrf-header.ts`, the `hc` client left in `features/api/client.ts`, `features/api/server-fetch.ts`'s board half
- Modify: `server/app.ts` (`/api/*` answers a JSON 410 behind `accessAuth` and never a page), `server/routes/share.ts`, `server/middleware/search-limit.ts` (keep `allowSearch` and `SEARCH_RETRY_AFTER_MS`, delete the middleware), `packages/domain/src/{read-params,social-params}.ts`, `mutator.accepted.json`
- Docs: design doc §3.1, §3.2, §8.4, §9; `CLAUDE.md` (architecture, "MCP のツールも REST も"); `README.md` (diagram, limits, share checks); skills `adding-hono-service-routes`, `deploying-bot-2ch`, `diagnosing-missing-edge-compression`

- [ ] **Step 1: Move what the share routes import** (`postsQuery`, `chunkQuery`, `readThreadPosts`) from `routes/threads.ts` to `server/share-posts.ts` with their tests. Run `pnpm test`. Expected: PASS.
- [ ] **Step 2: Write the failing test** in `app.test.ts`: `it.each(['/api/boards', '/api/threads/<id>/posts', '/api/viewer', '/api/shares'])('%s is a JSON 410 GONE', ...)`: status 410, body `{ error: 'GONE' }`, `renderPage` spy not called. The share host keeps its 404 for `/shared`, `/api/shares` and the rest. Expected: FAIL.
- [ ] **Step 3: Delete the files above,** and the `*Query` schemas nothing imports any more (`getUpdatesQuery`, `listBoardsQuery`, `listThreadsQuery`, `searchQuery`, `getMentionsQuery`, `latestPostsQuery`, `hotThreadsQuery`). Keep the `query*` number schemas the share routes use.
- [ ] **Step 4: Update the docs and the accepted mutants.** State in the design doc that the UI has no public REST API and that `/_serverFn/*` is private to the bundle.
- [ ] **Step 5: Run `pnpm lint && pnpm typecheck && pnpm test && pnpm test:workers && pnpm smoke && pnpm mutate`.** Expected: PASS.
- [ ] **Step 6: Commit** `refactor(web)!: delete the UI's REST routes`. PR, review, merge, deploy.

## Not verified yet

- That a server function sees `context.services` on workerd, over HTTP and in process during SSR, and that a forged client context loses to it. Read from Start's source only; Task 1 Steps 5-7 prove it.
- That every `T` above passes Start's compile-time serialization check. `pnpm typecheck` in Task 2 shows it.
