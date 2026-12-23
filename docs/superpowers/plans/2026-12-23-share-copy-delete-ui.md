# 公開と同時のコピー・表の横スクロール・スレ / レスの削除 UI・浮きボタン

順序は 1 → 7。どれも Red → Green → Refactor で進め、項目ごとに commit する。

## 1. 外部に公開 = 公開 + コピー

- 調べたこと: WebKit は user gesture の外の `clipboard.write` / `writeText` をすぐ拒否する（webkit.org/blog/10855）。`ClipboardItem` は MIME ごとに Promise を取れるので、書き込みを押した瞬間に始めて URL は後から渡せる（web.dev/articles/async-clipboard の Safari 向けの注意）。Chrome の `ClipboardItem` が Promise を取るのは 98 から、文字列に解決する Promise は 133 から（MDN browser-compat-data）。だから Promise は `Blob` に解決させ、作れない / 書けないときは答えの後に `writeText` を試す。
- `share.ts` に `copyPromised(deps, text: Promise<string>)`。`clipboard.write` は同期的に呼ぶ。
- automaton: `public{url, copy}`。`copy` は `settled | waiting | copied | failed`。`published` で `waiting`、`copied{url, outcome}`（URL が一致するときだけ）で `copied` / `failed`、`fx` が `report{outcome}` を 1 回出し `issued` で `settled`。公開に失敗した公開はコピーの結果を event にしない。
- spec: `specs/share-control.qnt` に不変条件 `reportsOnlyPublished`（報告は成功した公開 1 回につき高々 1 回）と `reportNamesShownURL`、bug module、witness `neverCopyFailed` を足す。

## 2. 共有 = いつもコピー

- `shareLink` / `isAbort` / `isCoarse` / `PointerMedia` / `share` と outcome `shared` / `cancelled` を消す。`ShareButton` の `title` も消す。

## 3. 表

- `<table>` を、名前付きでフォーカスできるスクロール領域（`role="group"`、`tabIndex=0`）で包む。レスごとに landmark を増やさないよう `region` にはしない。セルは `nowrap`。
- browser（Chromium / WebKit、375px）: 長い日本語・リンク・inline code が 1 行、箱だけが横に動く、ページは動かない、キーで動く、`table` / `columnheader` / `cell` の role が残る。

## 4. スレ・レスの削除（管理者だけ）

- REST: `DELETE /api/threads/:id` と `DELETE /api/threads/:id/posts/:no`（`requireSameOriginJSON`、理由必須、`services.moderation`）。レスは MCP と同じく `postDeleted` を `waitUntil` で流す。
- 板の削除の automaton を `features/moderation/delete-control/` に一般化する（target = board / thread / post を状態に持つ）。`specs/board-delete.qnt` に「レスの削除は終わると閉じて次を開ける」を足す。
- 確かめ方: 板は理由 + ID の入力（失うものが最大）。スレは理由 + 題名と件数を示す確認。レスは理由 + 番号を示す確認。
- スレの view に driver を 1 つ置く（`DeleteProvider`）。レスのメニューとヘッダーは「開く」だけを呼ぶ。スレの削除後は板へ、レスはその場で「削除済み」に差し替え、フォーカスはそのレスへ。
- `ViewPolicy.adminControls` で公開ページには出さず、`/api/viewer` も読まない。

## 5. 板の削除ボタンをアイコンに

- 名前は `Delete board` のまま。確認は変えない。`ConfirmDeleteDialog` は trigger を任意の要素にでき、入力の確認も任意にする。

## 6. docs

- CLAUDE.md・設計書・README の「閲覧専用の例外」。

## 7. 浮きボタン（案 A: 右下に縦積み）

- 先頭へ: ページの一番上（タイトルごと、scrollY 0）へ即時に移り、フォーカスはレス 1 に置く（スクロールはさせない）。レス 1 が無ければ先に読む。既存の `jumpPost{no: 1}` に着地点 `align: 'page'` を足しただけで、待っている Latest / ジャンプは同じように置き換わる。状態の移り方は `thread-follow.qnt` の `JumpPost` のままなので event は足さない。
- 出るのはページを 200px より多くスクロールしたとき（user の決定。ちょうど 200px では出ない）。フォーカスを持ったまま消えるときは最新へに渡す。
- 戻る: standalone だけ。アプリ内の履歴があれば戻り、無ければ板へ。`>>N` の移動は router の履歴に積む（生の `pushState` だと router の index が 0 に戻り、板へ行ってしまう）。レス本文の `[x](#res-N)` が作るブラウザの履歴からも戻れるようにする。
- `viewport-fit=cover` と `env(safe-area-inset-*)`。375px（standalone を含む）で重なりを確かめる。
