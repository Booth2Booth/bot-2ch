# Share / copy links in the thread view

Installed as a PWA (standalone, no URL bar) the reader cannot copy a thread's or a post's link. Add a 共有 button to the
thread heading and a ⋯ menu with 「このレスのリンクをコピー」 to each post.

## Decisions

- URL = `location.origin + location.pathname` (hash and search dropped), read in the press handler. A post's URL adds
  `#res-N` (`postElementID`, the anchor `useHashJump` already reads). No router hooks: the view's tests mount no router.
- Thread: `navigator.share({ title, url })` when it exists and the primary pointer is coarse (phones share, PCs copy); otherwise `navigator.clipboard.writeText(url)`. An
  `AbortError` from share is the reader cancelling: nothing is shown. Any other share error falls back to the clipboard.
- Post: always the clipboard (the item says コピー).
- One polite `<output>` per thread shows 「コピーしました」 or 「コピーできませんでした」 for 3 s. A provider holds the
  message and the timer; the report callback goes through a context whose value never changes, so the 1000 memoised
  posts do not re-render when the message does.
- ⋯ is a react-aria `MenuTrigger` (the `packages/ui` context-menu is pointer-positioned), only on `variant="list"`, and
  sits beside the `<header>`, not in it (the article is labelled by the header).

## Tasks (Red → Green each)

1. `features/thread/share.ts` + `share.test.ts`
   - `threadURL` drops hash and search; `postURL` adds `#res-N` and round-trips through `postNoOfHash`
   - `shareLink`: shared / cancelled (AbortError, no clipboard call) / other share error → copy / no share → copied /
     writeText rejects → failed / no clipboard → failed
   - `copyLink`: copied / failed / no clipboard → failed
   - `linkNotice`: copied and failed have a message, shared and cancelled none
2. `features/thread/share-notice/` provider + `<output>` + `useReportLink`; tested through the thread view.
3. Thread view (`thread-view.test.tsx`): 共有 opens share with the title and URL; without share it copies and shows
   「コピーしました」, gone after 3 s; a clipboard failure says so; a cancelled share shows nothing.
4. Post item: ⋯ → 「このレスのリンクをコピー」 copies `…/<board>/<thread>#res-N` and shows the notice; the preview has no ⋯.
5. Checks: `pnpm lint && pnpm typecheck && pnpm test`, and the web browser tests under `src/features/thread`.
