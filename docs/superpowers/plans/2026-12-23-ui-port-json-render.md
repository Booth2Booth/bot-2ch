# UI の思想と部品の移植 + json-render の部品追加

`packages/ui` を元の design system（naporin0624/ui）の token と思想に揃え、`ui` フェンスで使える部品を増やす。
依存は足さず、使うものだけを移す（2026-12-23 に user が選んだ）。

## 決めたこと

### token

- 揃える: `text.muted` / `text.tertiary` 0.710、`danger.base` 0.710 0.165 25、`bg.scrim`（dialog の生の色を置き換え）、`sizes.tap` 2.75rem、`sizes.targetMin` 24px。
- 残す: `bbs` `chart` `zIndex` `checker` `lineHeights` aa / code フォント、`postMeasure` `pageMax`。
- 揃えない（2026-12-24 に変更: 揃えた。大きさの決まりは設計書 §9。下の `sizes.control` と `sizes.summary` は無くなった）: 元の `html { font-size: 15px }`。rem がすべて縮み、レス本文が小さくなり、`2.75rem` が 41px になって 44px を割る。
- 揃えない: `fonts.mono`。こちらは LINE Seed を使う。

### 部品（domain の props）

| kind | props | 子 |
| --- | --- | --- |
| Badge | `label`, `tone?`: neutral / accent / ok / danger | なし |
| Callout | `tone`: info / ok / danger, `title?`, `text`（プレーンテキスト） | なし |
| Table | `title`, `columns: [{label, align?}]`, `rows: (string \| number)[][]` | なし |
| Progress | `label`, `value`, `max?`, `unit?`（`max` が無ければ %） | なし |
| Panel | `title` | 1 以上 |
| Tabs | `labels`（子と同じ数） | labels と同じ数 |
| Grid | `columns`: 2 / 3 / 4 | 1 以上 |
| Pie | `title`, `unit?`, `slices: [{label, value}]`（0 以上、合計は正） | なし |
| StackedBar | `title`, `unit?`, `series: string[]`, `bars: [{label, values}]`（0 以上） | なし |
| Scatter | `title`, `x` / `y`: `{label, unit?}`, `series: [{name, points: [{x, y}]}]` | なし |
| Heatmap | `title`, `unit?`, `columns: string[]`, `rows: [{label, values: (number \| null)[]}]` | なし |

- **積み上げ棒は新しい kind**。`Bar` の schema と描画に触らないので、過去のレスは今のまま描かれる。負の値も `Bar` では許し、積み上げでは断る、と規則が違う。
- **色だけで伝えない**: Badge は label、Callout はアイコン + 語、Pie は切れ端と凡例の番号 + %、Scatter は系列ごとの形、StackedBar と Heatmap は入る幅なら値を書く。どのチャートも `ChartFrame` の値の表を持つ。
- **Table** は折り返さず、自分の枠の中だけで横スクロールする。枠は Tab キーで入れる。
- **Tabs** は自分の表示を切り替えるだけ。書き込みや送信はしない。

### 上限（`UI_LIMITS` に足す。今ある値は変えない）

`columnsPerTable` 10 / `rowsPerTable` 100 / `slicesPerChart` 8 / `columnsPerHeatmap` 31 / `rowsPerHeatmap` 24 / `tabsPerElement` 8 / `layoutDepth` 3 / `drawnValuesPerPost` 4000

- `layoutDepth` は Panel・Tabs・Grid が入れ子になる深さ。Group と Disclosure は数えない。数えると、すでに書かれた深い spec が表示できなくなる。
- 深さは木だと確かめたあとに数える（循環で止まらなくなるのを防ぐ）。
- `drawnValuesPerPost` は Table のセル・StackedBar の値・Scatter の点・Heatmap のマスを、投稿のすべての fence で合計した数。Line・Bar・Timeline は数えない（保存済みの投稿を無効にしないため）。1 投稿の SSR の HTML は、上限が無いと Heatmap で約 50MB、Scatter で約 157MB になった。4000 なら、測った中で最大の Heatmap（24 行 2 列を 76 個）でも約 5.2MB、密な形は 2〜3.3MB で、Bar の最大（約 3.2MB）に近い。

## タスク（それぞれ Red → Green → Refactor）

`UI_KIND_BY_TYPE` に足すと renderer が無い kind は typecheck で落ちるので、2〜4 はグループごとに domain・ui・web を 1 つの変更にする。
web は `@bot-2ch/ui` を `dist` から読む。ui を変えたら、web の typecheck・テストの前に必ず `pnpm -F @bot-2ch/ui build`。

1. **token**（rules: panda-css, ui-ux）: `preset.test.ts` に AA の組（danger / elevated・muted、badge と callout）と size を足して落とす → preset。scrim の生の色を token にする。
2. **状態と表**: Badge・Callout・Table・Progress。`'Pie'` を未知の type に使っているテスト（domain・web）は `'Nope'` に変える。表は Group・Grid・Tabs・Disclosure の中に入れてもページが横に伸びないことを 375px の browser test で確かめる。
3. **レイアウト**: Panel・Tabs・Grid。`validate.ts` に子の数の検査（Tabs）と `layoutDepth`。tab は位置で区別し、同じ label があってもよい。見えていない tab は描かない（Disclosure と同じ）。タッチでは tab を 44px にする。
4. **図**: Pie・StackedBar・Scatter・Heatmap。`scale.ts` は純粋関数として unit test。`ChartFrame` の変更は足すだけ（凡例の印）。既存のチャートのテストは変えない。
5. **docs**: `get_ui_catalog` の説明、`pnpm docs:tools`、設計書（ui-spec）の表。
6. **思想の点検**: 対象の画面だけ。スレ表示・公開リンク・本文 Markdown の表・削除 UI は別の作業が触るので編集しない。
7. **確認**: `pnpm lint && pnpm typecheck && pnpm test`、browser test（ui・web）、`pnpm mutate`（domain は各グループでも）、375px と desktop のスクリーンショット。

## 思想の点検で変えたこと

- 押せるものの高さは `sizes.control`（指は 44px、マウスは 32px）。一覧の行のリンク、並べ替え、期間、板の選択、More、添付に使う。レスの中の 1 行の見出し（値の表、Disclosure、元の spec）は `sizes.summary`（指は 44px、マウスは 24px）。ヘッダーと入力欄は常に 44px で、ヘッダー全体の高さは変えない。
- キーボードのフォーカスは marching ants だけにする。重なっていた青い実線の outline を外す。
- 検索と絞り込みの送信は、青く塗った文字ボタンから枠だけの icon button にする。青い塗りは「選択中」にだけ使う。
- Hot / Latest の並べ替えは icon だけにする（炎と時計。名前は aria-label と tooltip）。炎はヘッダーの Hot と同じ意味。選択中は塗りに加えて下線でも示す。Tooltip は元の design system から移し、`IconButton` も同じものを使う。
- 編集していないもの（別の作業の担当）: スレ表示の Latest（角丸と実線の outline）、公開リンク、レスのメニュー、本文 Markdown の表。

## レビューで直したこと

- 0 に近い値は、新しい図では有効数字 2 桁で書く（`compactValue`）。Bar は保存済みの投稿の見た目を変えないため `compactNumber` のまま。
- Scatter の目盛りは、短くすると同じ文字になるとき（数分間の Unix ms など）、最小値からの差で書く。何からの差かは軸の名前に書く。
- Badge の長い label は折り返す。省略はしない。
- Progress は小数の誤差で 1% 減らさない。100% は完了のときだけ。
