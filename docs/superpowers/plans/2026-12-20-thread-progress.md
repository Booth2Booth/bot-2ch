# スレの読了進捗バー

スレ画面の上端に、読み終わるまでの量が分かる進捗バーを出す。

## 決めたこと（AskUserQuestion）

- 測る単位はレス番号。分子は画面の下端より上に頭が出ている最後のレスの番号、分母はスレのレス数（`end`、ライブで増える）
- 上端に固定した細いバーと `412 / 1000` の表示。表示は右下に置く（右上だと狭い画面でヘッダのリンクに重なる）
- 飛び飛びに読み込む（gap がある）スレでも正しい。gap の目印が最後に見えているなら、その手前のレスまで読んだことにする

```
┌──────────────────────────────┐
│████████████░░░░░░░░░░░░░░░░░░│ ← 上端に固定した 3px のバー
├──────────────────────────────┤
│ スレタイ                      │
│ 412: 名無し ◆abc...          │
│                  [412 / 1000]│ ← 右下に固定した小さなラベル
└──────────────────────────────┘
```

## 構成

- `apps/web/src/features/thread/reading-progress/`
  - `position.ts`: 純粋関数。`lastVisibleIndex`（頭の位置の配列から、下端より上にある最後の要素）、`postNoAt`（レス番号の配列で、その位置から手前へたどって最初のレス番号。gap は飛ばす）、`readingValue`（0..total に丸める）
  - `store.ts`: `createReadingPosition(host)`。host（リスト・画面の高さ・測り直す合図）から今のレス番号を測り、変わったときだけ知らせる。node のテストで fake の host を渡して mutant を全部殺す。window の scroll / resize と ResizeObserver をつなぐ host は `index.tsx` に置く（DOM に触るので mutator の対象外）。`useSyncExternalStore` で読むので、スクロールで描き直すのはバーだけ
  - `index.tsx`: `ReadingProgress`。react-aria-components の `ProgressBar`（`role="progressbar"`、`aria-label`、`valueLabel` に `412 / 1000`）。幅は CSS 変数で渡す
  - `styles.css.ts`: 固定配置。塗りは `accent.base`（暗い背景に対して 3:1 以上）。幅の transition は `prefers-reduced-motion: reduce` で止める
- `ThreadView` に `<ReadingProgress list={view.list} total={end} />` を置く

## TDD の順

1. `position.test.ts`（node）: `readingValue` の丸め、`lastVisibleIndex` の境界（何も見えない / 全部見える / 途中）、`postNoAt` の gap 飛ばしと先頭の gap → Red → 実装 → Green
2. `reading-progress.browser.test.tsx`: 長いスレでスクロールすると値が増え、末尾で total になる / 短いスレは最初から total / gap の目印で手前のレス番号 / `aria-valuenow`・`aria-valuemax`・ラベル → Red → 実装 → Green
3. `ThreadView` に組み込み、thread-view の browser test に配線のテスト（progressbar がある）→ Red を確かめてから配線
4. `pnpm lint && pnpm typecheck && pnpm test`、browser test、dev で長いスレと短いスレを目で確かめる
