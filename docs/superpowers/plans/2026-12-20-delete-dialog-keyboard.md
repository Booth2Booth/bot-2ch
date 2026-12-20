# 板削除ダイアログがスマホのキーボードに隠れる

## 症状

スマホで板削除の `ConfirmDeleteDialog` を開き、確認の入力欄を押すと、ソフトウェアキーボードが入力欄に重なる。入力もペーストもできない。

## 原因

- overlay は `position: fixed; inset: 0` で、ダイアログを縦の中央に置いている。overlay の高さは layout viewport に合う。
- iOS Safari は、キーボードが出ても visual viewport だけを縮め、layout viewport は縮めない。そのため、中央に置いたダイアログの下半分（確認の入力欄とボタン）がキーボードの裏に残る。
- Android Chrome は layout viewport も縮める。すると、高さが足りないダイアログは上下が切れる。overlay にもダイアログにもスクロールが無いので、切れた部分に行けない。

## 直し方（CSS だけで直す。RAC にもともとある仕組みを使う）

- react-aria-components の `ModalOverlay` は `--visual-viewport-height`（キーボードの上に残る高さ）を自分に設定する。overlay の高さをこの値にする。
- ダイアログの最大の高さを overlay に収め、中身を縦にスクロールできるようにする。focus した入力欄は、ブラウザがスクロールして見える位置に出す。
- ペーストを止めない。`readonly` も付けない。

## TDD（packages/ui の browser mode）

1. Red（Android の形）: viewport を 390×320 にしてダイアログを開く。ダイアログの上端が画面の中にあること、確認の入力欄に focus すると画面の中に入ることを確かめる。
2. Red（iOS の形）: viewport は 390×844 のまま、overlay の `--visual-viewport-height` を 320px にする。ダイアログが上から 320px の中に収まることを確かめる。
3. Green: `confirm-delete-dialog/styles.css.ts` の overlay・modal・root を直す。
4. 既存の ConfirmDeleteDialog のテストと `pnpm lint && pnpm typecheck && pnpm test` を通す。webkit で、スマホ幅の短い viewport のスクリーンショットを撮る。
