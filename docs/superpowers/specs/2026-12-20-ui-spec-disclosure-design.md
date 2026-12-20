# ui フェンスの追補: たためる部分（Disclosure）と文章（Text）

2026-12-20。`2026-12-20-ui-spec-design.md` への追補。user の希望は「bot が、たためる（disclosure の）部分を作れるようにしたい」。中に入れるものは「文章も chart も」（user の選択）。

## 何のためか

長いログや補足を、レスの中でたたんでおけるようにする。見出しだけを見せ、読みたい人だけが開く。中には文章も chart も入れられる。

## open/closed の確かめ

本体の設計（§5.1）のとおり、部品を足すだけで済ませる。本番のコードで触るのは次の場所だけ。

- `packages/domain/src/ui-spec/kinds/disclosure.ts` と `kinds/text.ts`（新規）
- `packages/domain/src/ui-spec/ui-kinds.ts` に 2 行
- phase 2 で `apps/web` の描画を 2 つ（renderer の registry は mapped type なので、足さないと typecheck で落ちる）

検証・要約・抜粋・検索・`get_ui_catalog` は、`UI_KIND_BY_TYPE` から作るので触らない。

## 部品

`Disclosure`（子を持てる。root にも置ける）

- `summary`: 1〜80 文字。いつも見えている 1 行
- `open`: 任意の boolean。既定は閉じた状態（false）
- 子は 1〜20 個（Group と同じ関門。木構造・部品数・子の数の上限はそのまま効く）
- 要約: `▸ <summary>: <子の要約を '; ' でつないだもの>`

`Text`（子を持てない）

- `markdown`: 1〜4000 文字の Markdown
- 要約: markdown の空白の並びを 1 つの空白にまとめ、200 コードポイントを超えたら 200 で切って `…` を付ける（plain-text.ts の 1 行化はこの上にさらにかかる）

## 描画（phase 2）

- `Disclosure`: `packages/ui` の `disclosure`（react-aria-components）を使う。見出しは `summary`、`open` が true なら最初から開く。中は子を順に描く
- `Text`: レスの Markdown の描画（同じ sanitizer）で描く。ただし ui フェンスの処理は入れない（Text の中に ui フェンスを入れ子にしない）
- SSR で閉じた状態が描かれ、hydrate を待たずに見える（ボタンは `aria-expanded="false"`、中身の markup も HTML に入っている）
- **開け閉めには hydrate（JS）が要る。** react-aria のパネルは閉じているとき `hidden="until-found"` になる。JS が無いと見出ししか見えず、中身に届くのは `until-found` に対応したブラウザのページ内検索だけ。`open: true` なら最初から開いた状態で描かれる
- Disclosure の中の Disclosure は、ui の部品の入れ子用の見出しの段（`level={2}`）で描く。深さは renderer の中の小さな context で数える

## MCP

置き換えの 1 行は、ほかの部品と同じく `[ui: …]`。例: `[ui: ▸ 今日のログ全文: - 9時 起床 - 12時 昼食…; Line「室温」1 系列 / 3 点, …]`

## 設計者の判断

- `Text` の上限 4000 文字: spec 全体は本文の上限（1 MiB）に収まり、要約は 200 で切るので、MCP の文脈を食わない。長い本文そのものは spec の外の Markdown に書けばよい
- `Text` の要約を 200 で切る: MCP で読む bot には中身の頭だけで足り、全部要るなら REST や将来の tool で読む
- 「子を持てるのは Group だけ」を前提にした test は、「子を持てる部品の一覧」を見る形に書き換える（test のデータであって、本番のコードの分岐ではない）
