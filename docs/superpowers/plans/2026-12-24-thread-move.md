# Move a thread to another board: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin moves a thread to another board, from MCP or from the thread's ⋯ menu, and its posts, attachments, `>>N` and public link stay as they are.

**Architecture:** One D1 batch rewrites `threads.board_slug`, records the move in `thread_moves` and recomputes both boards' `last_posted_at`. The move's row id orders the signals: each board room remembers the last move it saw per thread, so a late signal cannot bring a row back. The thread route redirects an old URL to the current board.

**Tech Stack:** D1 + drizzle, neverthrow, Hono, MCP SDK, Durable Objects, TanStack Router / Query, react-aria-components, quint, vitest, mutator.

**Spec:** `docs/superpowers/specs/2026-12-24-thread-move-design.md`

## Start condition

Execution method, chosen by the user: superpowers:subagent-driven-development.

Chosen by the user: start after `fix/hardening-medium` and the `fix/low-*` branches are in `main`. They change `room.ts`, `board-batch.ts`, `room.qnt`, `moderation.ts`, `ports.ts`, `write-guard.ts` and `mcp/server.ts`. Then:

1. `git fetch origin && git merge origin/main`, and re-read every file listed under **Modify** below.
2. Check whether `feat/semantic-search` is in `main`. If it is, do Task 2 Step 6. If it is not, that branch adds the reset when it lands.
3. Check whether release 1 of `2026-12-23-server-functions.md` is in `main`. If it is, Task 4 adds a server function to `server/page/writes.ts` in place of the REST route, with the same input and the same errors.

State on 2026-12-24, at the start: the hardening branches are in `main` (migrations up to 0023). `feat/semantic-search` landed during Task 2 (0024, 0025): its trigger resets the posts of a moved thread, so Task 2 Step 6 became tests only and the migration here is 0028. The server functions are not in `main`, so Task 4 keeps the REST route. Check both again before the PR.

## Global Constraints

- Only `ADMIN_PRINCIPALS` may move a thread, by the guard inside the service.
- `reason` is required, by the domain's `reasonSchema`.
- Post numbers, `created_at` and `threads.last_posted_at` never change in a move.
- `thread_moves` reaches no reader: no API, MCP tool or page returns it.
- The frame a browser gets stays `threads { upserted, deleted }`. No new frame type.
- Redirects are 307, never 301 or 308.
- The migration number is the next free one in `main`, made by `drizzle-kit generate`. Never hand-edit it.
- Every state is an automaton with `transition` and `fx` (`state-machines`), with its spec written first.
- No personal values in tracked files: absolute paths, profiles, domains, emails.
- Other sessions share this machine, so a task runs only the tests its files touch: `VITEST_MAX_WORKERS=4 nice -n 10 pnpm exec vitest run <paths>`, then `nice -n 10 pnpm typecheck` and oxlint on its files. This replaces every `pnpm test` and `pnpm mutate` in the tasks below. The push gate runs the full set and the mutation gate once, on the finished branch; no mutant may survive there in `packages/domain` or `server/services`. One command at a time. Instead of `pnpm spec:run`, run each command of the spec you changed by hand as `nice -n 10 mise exec -- quint run … --n-threads 4`; the flag stays out of the spec's header. At most three browser test files in a run. Never set `VITEST_MAX_WORKERS` for a push or for mutator, and never use `GATE_SKIP` or `MUTATOR_SKIP`.
- Commit each task on the branch. Ship by PR; merge when the review agent says it is ready, then deploy.

## Review Focus

- A post lands while the thread is being moved: the row shows on the new board only, and the post is kept (Tasks 1, 2).
- `delete_board` on the destination runs at the same moment: no live thread is left on a deleted board (Task 2).
- The move succeeded but its answer was lost, and the admin presses the button again: the dialog ends as a success, with one history row (Tasks 2, 6).
- A link to the new URL opened in a tab whose cache still has the old board: it stays on the new URL (Task 7).
- The thread is deleted right after a move, while the delete still holds the old board: the new board drops the row at its next periodic pull, 45-90 s after the last signal, later while signals keep coming (Task 3).

## File Structure

| File | Responsibility |
| --- | --- |
| `specs/room.qnt` | `boardBatch` gains departures, arrivals and placements |
| `specs/thread-move-control.qnt` (new) | The move dialog |
| `apps/web/src/db/schema.ts` + migration | `threadMoves` |
| `packages/domain/src/errors.ts` | `ThreadAlreadyOnBoardError`, `ThreadMovedError` |
| `apps/web/src/server/repositories/moderation.ts` | `moveThread`: the batch |
| `apps/web/src/server/services/moderation/move.ts` (new) | Refusals, the read after the write, the signal |
| `apps/web/src/server/services/realtime/placement.ts` (new) | Which move of a thread a board room saw last |
| `packages/ui/src/move-dialog/` (new) | The dialog, controlled, no data |
| `apps/web/src/features/moderation/move-control/` (new) | `machine.ts`, `run.ts`, `targets.ts`, `words.ts`, `move-dialog.tsx` |
| `apps/web/src/features/route/canonical-board.ts` (new) | Whether a thread URL names the thread's board |

---

### Task 1: The board room orders moves

**Agent:** `api-developer`. **Rules:** `state-machines`, `tdd`, `mutator`. **Skill:** `checking-lifecycles-with-quint`.

**Files:**
- Modify: `specs/room.qnt`, `server/services/realtime/{board-batch,wire,route-signal}.ts`, `server/services/types.ts`, `realtime/room.ts`
- Create: `server/services/realtime/placement.ts`
- Test: `placement.test.ts`, `board-batch.test.ts`, `wire.test.ts`, `route-signal.test.ts`, `test/workers/room.workers.test.ts`

**Interfaces (produced):**

```ts
// placement.ts
export type Placement = { readonly threadID: ThreadID; readonly move: number; readonly place: 'here' | 'away' };
export const MAX_PLACEMENTS = 500;
export const isAway = (placements: readonly Placement[], threadID: ThreadID): boolean;
/** The same reference when `next.move` is not above the move already known for the thread. */
export const place = (placements: readonly Placement[], next: Placement): readonly Placement[];

// board-batch.ts: what the batch stores and sends, and what a notify may carry
export type BoardChange = /* upsert | deleted, as today */ | { readonly kind: 'departed'; readonly threadID: ThreadID };
export type BoardNotice =
  | Extract<BoardChange, { kind: 'upsert' | 'deleted' }>
  | { readonly kind: 'departed'; readonly threadID: ThreadID; readonly move: number }
  | { readonly kind: 'arrived'; readonly thread: Thread; readonly move: number };

// types.ts, in RealtimeSignal
| { readonly kind: 'threadMoved'; readonly from: BoardSlug; readonly move: number; readonly thread: Thread }
```

`BoardBatchEvent`'s `notify` and `RoomCall`'s `board` carry a `BoardNotice`. `idle` and `queued` gain `placements`, and `fx(queued)` gains `storePlacements` (storage key `placements`; absent reads as `[]`).

Rules of `onIdle` + `notify`, in this order:

1. A thread with a tombstone: ignored.
2. `departed` / `arrived` whose move is not above the known one: ignored.
3. `upsert` for a thread that is `away`: ignored.
4. `departed` replaces any pending upsert of the thread. A pending `deleted` stays.
5. `arrived` goes into the batch as an `upsert`. It replaces a pending `departed`; over a pending `upsert` the newer version wins, as today.

- [ ] **Step 1: Extend `boardBatch` in `specs/room.qnt`.** Model one board and a thread that leaves and comes back: `leave` and `comeBack` commit move 1, 2, 3 and each puts its notify in flight, in any order and possibly twice. Views are compared with `latest`, where an away thread has no row. Add the const `MOVE_ORDER` (false: the room forgets the move number, option B of the spec). Keep every existing invariant, and add:
  - `awayStaysAway`: once the room has the newest departure, no flush shows the thread until a later arrival
  - `caughtUpWhenQuiet`, exact for a thread that never moved and for a deleted one
  - `placedWhenQuiet`: once quiet, a moved thread has a row on this board only while it is here, and always then. The row may be an older version: a post's upsert can overtake `arrived`, and the periodic pull repairs it, 45-90 s after the last signal, later while signals keep coming (accepted in the design)
  - the witness `neverStaleAfterMove`, violated by design, which shows that accepted case
  - `deletedStaysDeleted`, extended to a late arrival
  - witnesses `neverCameBack` and `neverIgnoredStaleMove`
- [ ] **Step 2: Run the spec.** Add the command lines to the header, in the format `scripts/spec-run.ts` reads: `boardCorrect` with `safety` (holds), `boardBugNoMoveOrder` with `awayStaysAway` (violated, bug instance), and both witnesses (violated by design). Run `mise exec -- pnpm spec:run`. Expected: every line ends as its comment says.
- [ ] **Step 3: Write the failing table tests.**

```ts
// placement.test.ts
it.each([
  ['the first move of a thread is kept', [], away(1), [away(1)]],
  ['a later move replaces the earlier one', [away(1)], here(2), [here(2)]],
])('%s', (_, before, next, after) => expect(place(before, next)).toEqual(after));
it.each([['the same move', away(2)], ['an earlier move', here(1)]])('%s returns the same reference', (_, next) => {
  const known = [away(2)];
  expect(place(known, next)).toBe(known);
});
it('drops the oldest placement past MAX_PLACEMENTS'); // 501 threads: the first is gone, 500 stay

// board-batch.test.ts, each from an idle state
'an upsert of a thread that is away is ignored'                 // same reference
'departed(1) after a pending upsert leaves only the departure'
'arrived(2) before departed(1): the late departure is ignored'
'departed(1), arrived(2): the batch holds the upsert'
'arrived after the thread was deleted is ignored'
'a duplicate departed is ignored'                               // same reference

// wire.test.ts
expect(JSON.parse(encodeBoardBatch([{ kind: 'departed', threadID: THREAD_ID }]))).toEqual({ type: 'threads', upserted: [], deleted: [THREAD_ID] });

// route-signal.test.ts
expect(roomDeliveries({ kind: 'threadMoved', from: SLUG, move: 7, thread: moved })).toEqual([
  { room: { kind: 'board', board: SLUG }, call: { kind: 'board', change: { kind: 'departed', threadID: THREAD_ID, move: 7 } } },
  { room: { kind: 'board', board: moved.board }, call: { kind: 'board', change: { kind: 'arrived', thread: moved, move: 7 } } },
]);
```

- [ ] **Step 4: Run them.** `pnpm exec vitest run apps/web/src/server/services/realtime`. Expected: FAIL on the new cases only.
- [ ] **Step 5: Implement** the interfaces above. `RoomDO.#board` reads and stores `placements` beside `deleted`. A notice that changes only `placements` must still give a new state, even when `pending` is unchanged and the alarm is set, or the move number is lost. Leave the socket leases (`socket-lease.ts`, module `socketLease`) alone.
- [ ] **Step 6: Add the Workers test** in `room.workers.test.ts`: `departed` with move 1, then an upsert of the same thread, then the alarm. The socket gets one frame, with the thread in `deleted` and nothing in `upserted`.
- [ ] **Step 7: Run** `pnpm test && pnpm test:workers && pnpm mutate`. Expected: PASS, no survivors.
- [ ] **Step 8: Commit** `feat(realtime): order a thread's moves in the board room, so a late signal cannot bring its row back`.

---

### Task 2: The move in D1

**Agent:** `api-developer`. **Rules:** `drizzle-migration`, `tdd`. **Skill:** `db-migrate`.

**Files:**
- Modify: `db/schema.ts`, `server/repositories/{ports,moderation}.ts`, `server/services/write.fixture.ts`, `test/workers/seed.ts` (`thread_moves` before `threads` in `TABLES`)
- Create: the generated migration
- Test: `test/workers/thread-move.workers.test.ts`

**Interfaces (produced):**

```ts
export type ThreadMove = { readonly threadID: ThreadID; readonly from: BoardSlug; readonly to: BoardSlug; readonly reason: string };
// ModerationRepository
/** Moves a live thread that is on `from` to the live board `to`, in one batch; the move's number, or null when nothing moved. */
moveThread(move: ThreadMove, by: Principal, now: EpochMillis): Storage<number | null>;
```

- [ ] **Step 1: Add `threadMoves`** (`thread_moves`): `id` integer primary key autoincrement, `thread_id` → `threads.id`, `from_board` and `to_board` → `boards.slug`, `reason`, `moved_by`, `moved_at`, all not null; index `thread_moves_thread_idx` on (`thread_id`, `id`). Generate the migration. Check that the SQL is one `CREATE TABLE` and one `CREATE INDEX`, with no table rebuild.
- [ ] **Step 2: Write the failing Workers tests.** Boards `news` (created 1) and `dev` (created 2). `THREAD` on `news` was last posted to at 50, `OTHER_THREAD` on `news` at 30.

```ts
'moves the thread and records it'
  // number; row: { from_board: 'news', to_board: 'dev', reason: 'dev talk', moved_by: ALICE, moved_at: 90 }
'leaves post_count, created_at and last_posted_at of the thread as they were'
'recomputes both boards: news falls to 30, dev rises to 50'
'an emptied board falls back to its created_at'
'gives a later move a larger number'
it.each(['a deleted thread', 'a deleted destination', 'a missing destination', 'a thread that is no longer on `from`'])
  // null, no history row, board_slug unchanged
'a move racing delete_board of the destination leaves no live thread on a deleted board'  // Promise.all, both orders
'a post written during the move is kept and bumps the new board'
'search and list_threads find the thread under dev and not under news'
```

- [ ] **Step 3: Run them.** `pnpm test:workers thread-move`. Expected: FAIL, `moveThread` is not a function.
- [ ] **Step 4: Implement `moveThread`** as one `d1.batch`:

```sql
UPDATE threads SET board_slug = ?to WHERE id = ?id AND board_slug = ?from AND ?from <> ?to AND deleted_at IS NULL
  AND EXISTS (SELECT 1 FROM boards WHERE slug = ?to AND deleted_at IS NULL);
INSERT INTO thread_moves (thread_id, from_board, to_board, reason, moved_by, moved_at)
  SELECT ?id, ?from, ?to, ?reason, ?by, ?now WHERE changes() = 1 RETURNING id;
UPDATE boards SET last_posted_at = MAX(created_at, COALESCE((SELECT MAX(last_posted_at) FROM threads WHERE threads.board_slug = boards.slug), 0))
  WHERE slug IN (?from, ?to) AND changes() = 1;
```

The third statement is 0005's formula, deleted threads included. `changes()` there counts the INSERT, so a refused move changes nothing, even on a board whose stored value is above the formula (two posts committed out of clock order).

- [ ] **Step 5: Run** `pnpm test:workers`. Expected: PASS.
- [ ] **Step 6 (only if semantic search is in `main`): Mark the thread's posts as not indexed** in the same batch, only when the move happened, so the hourly job writes their new board to Vectorize. Until it runs, a semantic search filtered by board can miss them. Add the test `'marks every live post of a moved thread for indexing, and none when nothing moved'`.
- [ ] **Step 7: Commit** `feat(db): move a thread to another board in one batch, with a record of who moved it and why`.

---

### Task 3: The service

**Agent:** `api-developer`. **Rules:** `async-error-handling`, `function-style`. **Skill:** `chaining-neverthrow-results`.

**Files:**
- Modify: `packages/domain/src/errors.ts`, `server/services/types.ts`, `server/services/moderation/index.ts`, `server/services/unimplemented.ts`, `server/mcp/tool-result.ts` (hints)
- Create: `server/services/moderation/move.ts`
- Test: `server/services/moderation/move.test.ts`, `server/mcp/tool-result.test.ts`

**Interfaces:**
- Consumes: `ModerationRepository.moveThread` (Task 2), the `threadMoved` signal (Task 1)
- Produces:

```ts
export class ThreadAlreadyOnBoardError // code 'ALREADY_ON_BOARD', 409, retryable false, (threadID, board)
export class ThreadMovedError          // code 'THREAD_MOVED', 409, retryable true, (threadID)
export type MoveThreadInput = { readonly threadID: ThreadID; readonly board: BoardSlug; readonly reason: string };
export type MovedThread = { readonly from: BoardSlug; readonly to: BoardSlug };
// ModerationService
moveThread(admin: Principal, input: MoveThreadInput): ResultAsync<MovedThread, ThreadNotFoundError | BoardNotFoundError | ThreadAlreadyOnBoardError | ThreadMovedError | AdminGuardError>;
```

- [ ] **Step 1: Write the failing tests** with the fakes of `write.fixture.ts`:

```ts
'refuses a caller who is not an admin before reading anything'      // ForbiddenError, threads.require not called
'moves, then signals the thread as read after the write'            // notify: { kind: 'threadMoved', from: SLUG, move: 7, thread: <on dev> }
'answers from and to'                                               // ok({ from: 'news', to: 'dev' })
'a thread already on the board is refused and nothing is written'   // ThreadAlreadyOnBoardError
'a deleted thread is not found'                                     // ThreadNotFoundError
'an unknown destination is not found'                               // BoardNotFoundError
it.each(['full', 'archived'])('moves a thread that is %s')
// the repository answered null: read again and say why
'null, and the thread is deleted → ThreadNotFoundError'
'null, and the thread is now on the destination → ThreadAlreadyOnBoardError'
'null, and the destination is gone → BoardNotFoundError'
'null, and the thread is on a third board → ThreadMovedError'
'a failed signal, or a failed read after the write, is logged and the move still succeeds'
```

- [ ] **Step 2: Run them.** `pnpm exec vitest run apps/web/src/server/services/moderation`. Expected: FAIL.
- [ ] **Step 3: Implement `moveThread(deps, admin, input)`** in `move.ts`. Order: guard (`'move_thread'`), `requireLiveThread`, same board, `boards.require`, repository. The read after the write and the signal go through `deps.defer`. Use `requireLiveThread` of `services/thread/require-live-thread.ts`, which also refuses a thread on a deleted board. Leave the one in `moderation/index.ts` as it is: the deletes need its `ThreadRecord`.
- [ ] **Step 4: Add the hints** and their rows in `tool-result.test.ts`:
  - `ALREADY_ON_BOARD`: `The thread is already on this board; nothing to do.`
  - `THREAD_MOVED`: `Someone moved the thread at the same time. Read it again (read_thread) and decide whether it still needs to move.`
- [ ] **Step 5: Run** `pnpm test && pnpm mutate`. Expected: PASS, no survivors.
- [ ] **Step 6: Commit** `feat(moderation): move a thread as an admin, and tell both boards`.

---

### Task 4: MCP tool and REST route

**Agent:** `api-developer`. **Skill:** `adding-hono-service-routes`.

**Files:**
- Modify: `server/mcp/tools/moderation.ts`, `server/mcp/server.ts`, the `tools-list` snapshot, `server/routes/threads.ts`, `features/api/client.ts`, `README.md` (by `pnpm docs:tools`)
- Test: `server/mcp/tools/moderation.test.ts`, `server/mcp/route.test.ts`, `server/routes/threads.test.ts`, `features/api/client.test.ts`

**Interfaces (produced):**
- MCP `move_thread { thread_id, board, reason }` → `{ moved: { thread_id, from, to } }`
- `POST /api/threads/:id/move`, JSON `{ board, reason }` → 200 `{ moved: { threadID, from, to } }`
- `moveThread(client: ApiClient, threadID: ThreadID, board: BoardSlug, reason: string): Promise<void>`, which throws `ApiError`

- [ ] **Step 1: Write the failing tests.**
  - MCP: the service gets the verified principal and `{ threadID, board, reason }`; the answer has the shape above; a missing `reason` is `VALIDATION_FAILED`.
  - `route.test.ts`: `move_thread` is not in `DESTRUCTIVE`; its annotations are `readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false`.
  - REST: 200; 403 without the CSRF header; 401 without a principal; 409 `ALREADY_ON_BOARD`; 404 for a missing thread and for a missing board.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** The tool's description:

  > Move a thread to another board. Its posts, numbers, attachments and links stay, and old URLs redirect. Moving it back undoes it. get_updates filtered by the new board returns only posts it has not passed yet. Semantic search can miss its posts for an hour or more, until they are indexed again. Do not move the threads of the bot-2ch-memory plugin: it looks for them on their board. Admins only (ADMIN_PRINCIPALS); others get FORBIDDEN.

- [ ] **Step 4: Run** `pnpm docs:tools`, update the snapshot, read its diff, then `pnpm test`. Expected: PASS; the snapshot gains one tool.
- [ ] **Step 5: Commit** `feat(mcp): move_thread, and the same move over REST for the page`.

---

### Task 5: The dialog component

**Agent:** `component-test` for Steps 1-2, then `component-implementation`. **Rules:** `components`, `panda-css`, `semantic-html`, `ui-ux`.

**Files:**
- Create: `packages/ui/src/move-dialog/index.tsx`, `styles.css.ts`, `move-dialog.browser.test.tsx`
- Modify: `packages/ui/package.json` (export `./move-dialog`), `packages/ui/src/icons/index.tsx` (`MoveIcon`)

**Interfaces (produced):**

```ts
export type MoveDialogProps = {
  readonly title: string; readonly currentLabel: string; readonly current: string;
  readonly isOpen: boolean; readonly onOpenChange: (isOpen: boolean) => void;
  readonly destinationLabel: string; readonly placeholder: string;
  readonly options: readonly { readonly id: string; readonly label: string }[];
  readonly destination: string | undefined; readonly onDestinationChange: (id: string) => void;
  readonly reasonLabel: string; readonly reason: string; readonly onReasonChange: (reason: string) => void; readonly reasonMaxLength: number;
  readonly submitLabel: string; readonly cancelLabel: string;
  readonly isSubmitDisabled: boolean; readonly isPending: boolean; readonly errorMessage?: string; readonly onSubmit: () => void;
};
```

- [ ] **Step 1: Write the failing browser tests:** focus starts on the destination; the list opens above the modal and is chosen by keyboard; Escape closes the list first and the dialog second; while pending, Escape and the overlay do nothing and focus stays; the error has `role="alert"`; axe finds nothing in light and dark; at 320 px wide nothing overflows.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** with react-aria `ModalOverlay` / `Modal` / `Dialog` (role `dialog`), `Select` and `TextField` + `TextArea`. Follow `confirm-delete-dialog` for layout and pending behaviour. The submit button uses the normal primary colour, not the destructive one. `SelectField` does not fit: it is a settings row with a reset button.
- [ ] **Step 4: Run** the browser tests and `pnpm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): a dialog that asks for a destination and a reason`.

---

### Task 6: The move control on the thread page

**Agent:** `component-implementation`. **Rules:** `state-machines`, `react`, `colocation`, `declarative-data-loading`. **Skill:** `modeling-state-transitions`.

**Files:**
- Create: `specs/thread-move-control.qnt`, `features/moderation/move-control/{machine,run,targets,words}.ts`, `move-dialog.tsx`, and tests beside the four `.ts` files
- Modify: `features/moderation/thread-moderation.tsx`, `features/moderation/delete-control/targets.ts`, `features/api/social.ts` (export `HOT_KEY`, used by both `targets.ts`), `features/thread/cache.ts`, `features/thread/thread-menu/index.tsx`
- Test: `features/moderation/thread-moderation.browser.test.tsx`, `features/thread/thread-menu/thread-menu.browser.test.tsx`, `features/thread/cache.test.ts`

**Interfaces:**
- Consumes: `moveThread` of `client.ts` (Task 4), `MoveDialog` (Task 5)
- Produces:

```ts
// machine.ts
export type MoveTarget = { readonly threadID: ThreadID; readonly from: BoardSlug };
export type MoveInput = { readonly to: BoardSlug | undefined; readonly reason: string };
export type Move = MoveTarget & { readonly to: BoardSlug; readonly reason: string };
export type MoveFailure = 'forbidden' | 'invalid' | 'threadGone' | 'boardGone' | 'moved' | 'unavailable';
export type MoveState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'editing'; readonly target: MoveTarget; readonly input: MoveInput }
  | { readonly kind: 'submitting'; readonly move: Move; readonly request: 'requested' | 'sent' }
  | { readonly kind: 'failed'; readonly target: MoveTarget; readonly input: MoveInput; readonly failure: MoveFailure }
  | { readonly kind: 'done'; readonly move: Move }
  | { readonly kind: 'detached'; readonly answer: { readonly kind: 'waiting' | 'moved'; readonly move: Move } | { readonly kind: 'settled' } };
export type MoveEvent =
  | { readonly kind: 'open'; readonly target: MoveTarget }
  | { readonly kind: 'cancel' | 'submit' | 'succeeded' | 'issued' | 'detached' }
  | { readonly kind: 'destinationChanged'; readonly to: BoardSlug }
  | { readonly kind: 'reasonChanged'; readonly value: string }
  | { readonly kind: 'rejected'; readonly failure: MoveFailure | 'alreadyThere' };
export type MoveEffect = { readonly kind: 'move' | 'relocate' | 'follow'; readonly move: Move };

// features/thread/cache.ts
export const relocateThread = (data: ThreadPostsData, board: BoardSlug): ThreadPostsData; // every page; same reference when nothing changes
// thread-moderation.tsx, in Moderation
readonly moveThread: () => void;
```

`fx`: `submitting{requested}` → `move`; `done` → `relocate`, then `follow`; `detached{moved}` → `relocate` alone. `done` + `issued` → `idle`, because the page stays mounted. `rejected alreadyThere` counts as `succeeded`. `submit` needs a destination other than `from` and a reason that passes `reasonSchema`; the reason is trimmed.

- [ ] **Step 1: Write `specs/thread-move-control.qnt`**, on the pattern of `page-delete.qnt` (`ACK_REQUEST`, `DETACH_ENDS`, lost answers, retries). Invariants: `atMostOneRequest`, `alreadyThereIsDone`, `noNavigationAfterDetach`, `movedAtMostOnce`. One bug instance for each of the first three, and the witnesses `neverRetried` and `neverDone`. Run `mise exec -- pnpm spec:run`. Expected: every line ends as its comment says.
- [ ] **Step 2: Write the failing tests.**
  - `machine.test.ts`: every state × every event, and `fx` of every state.
  - `run.test.ts`, failures by status and `ApiError.code`: 409 `ALREADY_ON_BOARD` → `alreadyThere`; 409 `THREAD_MOVED` → `moved`; 404 `THREAD_NOT_FOUND` → `threadGone`; 404 `BOARD_NOT_FOUND` → `boardGone`; 403 → `forbidden`; 400 → `invalid`; anything else → `unavailable`.
  - `targets.test.ts`: `relocate` removes the thread lists of both boards, marks `HOT_KEY`, `BOARD_ACTIVITY_KEY`, `sharesKey` and `['search']` stale without a refetch, and rewrites the cached thread's board.
- [ ] **Step 3: Run them, implement, run again.** `follow` is `router.navigate({ to: '/$board/$threadId', params: { board: move.to, threadId: move.threadID }, search: true, hash: true, replace: true })`. The options come from `boardActivityQueryOptions`, read only while the dialog is open, without `from`; labels are `<title> /<slug>/`.
- [ ] **Step 4: Words** (the thread page's dialogs are in Japanese):

| Key | Text |
| --- | --- |
| title | `スレ「<title>」を移動` |
| current / destination / placeholder | `今の板` / `移動先` / `板を選ぶ` |
| reason / submit / cancel | `移動の理由` / `移動する` / `やめる` |
| forbidden | `スレを移動できるのは管理者だけです。` |
| invalid | `移動先を選び、理由を 1〜500 文字で書いてください。` |
| threadGone | `このスレは削除されています。` |
| boardGone | `移動先の板は削除されています。別の板を選んでください。` |
| moved | `ほかの人が同時にこのスレを移動しました。ページを開き直して確かめてください。` |
| unavailable | `スレを移動できませんでした。少し待ってから、もう一度押してください。` |

- [ ] **Step 5: Add `板を移動`** (`MoveIcon`) above `スレを削除`. The separator stays above both. Browser tests: only an admin sees it; the share page never does; after a move the URL is `/dev/<id>`, the dialog is closed and the scroll position is kept; the header does not shift.
- [ ] **Step 6: Run** `pnpm test`, the browser tests and `pnpm mutate`. Expected: PASS, no survivors.
- [ ] **Step 7: Commit** `feat(thread): let an admin move the thread from its menu`.

---

### Task 7: Old URLs

**Agent:** `api-developer`. **Rules:** `tanstack-router`, `declarative-data-loading`.

**Files:**
- Create: `features/route/canonical-board.ts` and its test
- Modify: `routes/$board/$threadId.tsx`, `scripts/smoke/smoke.ts`

**Interfaces (produced):**

```ts
/** The board the URL should name, or undefined when `board` is right. A mismatch with the cache is read again first: the cache may be the old one. */
export const canonicalBoard = async (deps: { readonly cached: BoardSlug | undefined; readonly read: () => Promise<BoardSlug> }, board: BoardSlug): Promise<BoardSlug | undefined>;
```

- [ ] **Step 1: Write the failing tests.**

```ts
'the cache agrees with the URL → undefined, and nothing is read'
'the cache disagrees and the server agrees with the URL → undefined'   // a new link over an old cache
'the cache and the server both disagree → the server board'
'the cache disagrees and names a third board → the server board, not the cached one'
'a failed read rejects'
```

- [ ] **Step 2: Run them, then implement.** In the loader, after `loadThread`: `read` is `getThread`, its 404 goes through `rethrowNotFound`, and the board it reads is written to the cache with `relocateThread`. Throw outside every `try`:

```ts
throw redirect({ to: '/$board/$threadId', params: { board, threadId }, search: true, hash: true, replace: true, statusCode: 307, headers: { 'Cache-Control': 'private, no-store' } });
```

`search` and `hash` must be `true`, not functions: Start refuses functional values during SSR. The server never sees the hash; the browser carries it over the 307.

- [ ] **Step 3: Extend the smoke test** on the built Worker: create two boards and a thread, move it with `move_thread`, then `GET /<old>/<id>?x=1` without following. Expected: 307, `Location` is `/<new>/<id>` with the query kept, `Cache-Control: private, no-store`. `GET /<new>/<id>` is 200. An unknown thread is still 404. If the route drops unknown search params, use one it knows, or assert the path alone and say so in the test.
- [ ] **Step 4: Run** `pnpm test && mise exec -- pnpm smoke`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(route): send an old thread URL to the board the thread is on now`.

---

### Task 8: Documents and the whole flow

**Files:** `docs/superpowers/specs/2026-12-18-bot-2ch-design.md` (§2.3 the signal, §4 the table, §8 the tool, §9 the UI exception), `CLAUDE.md` (UI: the exceptions become three), `README.md` (the UI note near the end)

- [ ] **Step 1: Update the three documents.** `CLAUDE.md` links the spec of this plan.
- [ ] **Step 2: Try it in a local build as an admin** (`BOT2CH_ADMIN_PRINCIPALS=dev@localhost`; check that `/api/viewer` says `admin: true`). Keep the old board and the new board open in two tabs, move a thread, and see the row leave one and join the other within about 2 s. Move it back and see the reverse.
- [ ] **Step 3: Run** `pnpm lint && pnpm typecheck && pnpm test && pnpm test:workers && mise exec -- pnpm spec:run && pnpm mutate`. Expected: PASS.
- [ ] **Step 4: Commit** `docs: moving a thread, the third exception to the read-only UI`, open the PR and have a review agent read all of it.
- [ ] **Step 5: After the merge, deploy** by `deploying-bot-2ch`. The migration only adds a table, so apply it before the code.
