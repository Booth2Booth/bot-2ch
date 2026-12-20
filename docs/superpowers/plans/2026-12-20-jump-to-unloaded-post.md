# Jump to an unloaded post (issue #3)

## Where things stand

f764754 and 9a4690b on main already load a post that is not loaded when the reader uses `>>N`'s "Go to post N" or opens a `#res-N` link. The follow automaton handles it with `jumpPost{where}` → `awaitingPost` → `postsShown`, and `fx` returns `loadPost`. The paging automaton reads `after=N-1&until=<gap end>`. jsdom and browser tests cover a post not loaded (both `>>N` and `#res-N`). jsdom covers a loaded `>>N`; no browser test does.

What is still open:

1. **Repeated jumps lose the second one.** Jump A (post not loaded) is in flight, and jump B is queued in paging, where the newest press wins. If A's read fails, `fetchRange` dispatches `postFailed` into follow, which ends B's wait. Paging then starts B's queued read. B loads, but nothing waits for it, so there is no scroll and no focus. The same race exists for a gap press: A's `gapFailed` clears the focus that B's press asked for.
   - Reproduced in jsdom: `keeps a second jump waiting when the read of the first one fails`. `res-150` gets into the DOM, but focus never moves.
2. **A browser test for a loaded `>>N`** (the issue asks for both loaded and not loaded).
3. **The link is a plain `<a>`.** CLAUDE.md asks for the react-aria-components `Link`. Under the app's `RouterProvider` (`routes/__root.tsx`), a RAC `Link` has two problems:
   - `useHref` sends `#res-N` through `router.buildLocation`, which returns `/news/abc/#res-N`, a different path.
   - A click calls `navigate`.

   RAC calls the `onClick` of a `Link` only for pointer and virtual clicks, never for Enter, so the action goes in `onPress`. The root's `useHref` and `navigate` leave in-page fragments alone (`features/route/router-href.ts`). Because RAC's router handling prevents the native click, the hash is pushed exactly once.

## The model change

Paging reports a failure to the reader side only when the read ends the paging in `failed`. A failure superseded by a queued press is not reported, because that press is what the reader now waits for.

- `PagingState.failed` gets `report: 'requested' | 'issued'`.
- `fx(failed, requested)` returns `[{ kind: 'reportFailure', request }]`. `issued` moves `requested` to `issued`.
- The driver runs `reportFailure` as `follow.dispatch(failedEvent(request))`. `fetchRange` only dispatches paging's `failed`.
- quint: `specs/thread-ranges.qnt` gets `Failed({ request, reported })` and the bug constant `REPORT_SUPERSEDED`. A ghost marks a failure reported while a queued press took over. The invariant is `failureReportsNewest`.

## TDD steps

1. Spec: edit `thread-ranges.qnt`. `correct` holds `safety`, `bugReportSuperseded` violates `failureReportsNewest`, and the witness `neverReported` is violated.
2. Red: `paging.test.ts` tables (failed carries `report`; issued marks it; fx reports once). The jsdom repro above is already Red.
3. Green: `paging.ts`, then the driver in `thread-view/index.tsx`.
4. Red, then Green: browser test `moves from >>N to a loaded post at once and focuses it`. It passes as soon as it is written, so get Red by breaking the `loaded` branch of `onJumpPost`.
5. RAC `Link`: `router-href.test.ts` (Red: missing module). The `reply-anchor` jsdom test goes under the app's `RouterProvider`. It is Red against the plain `<a>` (`data-rac`) and checks the `#res-N` href, no route change, one `pushState` and one jump. The browser tests render under the same `RouterProvider`, and Enter on the link must work in Chromium and WebKit.
6. `pnpm mutate` on the diff; kill the survivors.
7. `pnpm lint && pnpm typecheck && pnpm test`, browser tests (chromium + webkit), `pnpm spec:typecheck`.
