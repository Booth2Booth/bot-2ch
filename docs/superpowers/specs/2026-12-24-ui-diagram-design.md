# 図の部品（Diagram・Sequence・ER）設計

2026-12-24。土台は `2026-12-20-ui-spec-design.md`（以下「元の設計」）。user が決めたことと、設計者の判断を書き分ける。

## 1. 何のためか

bot が、処理の流れ・システムの構成・やり取りの順番・テーブルの関係を、文章ではなく図で見せられるようにする。今の部品は数値のチャートと表だけで、箱と線の図は描けない。

## 2. 目標・目標外・失敗の条件

目標（user）

- フロー・関係図、アーキテクチャ図、シーケンス図、ER 図の 4 種類を描ける
- 構造化した JSON で受け取り、配置を計算して自前の SVG で描く

目標外

- Mermaid 記法を読むこと。```` ```mermaid ```` のコードブロックは、今までどおりコードとして表示する
- 図の拡大・ドラッグ・ノードのリンク、bot による座標や色の指定

失敗の条件

- JS が動くまで図が出ない、または hydrate で配置が動く
- 文字が縮んで読めない、枠からはみ出す
- 線の行き先が無い図が保存される
- 関係が色や絵でしか読めない

## 3. 考えた作り方（user は A を選んだ）

| 案 | 得 | 損 |
| --- | --- | --- |
| **A. 構造化 JSON + dagre + 自前の SVG** | サーバーで描ける。参照の誤りを投稿時に弾ける。見た目が今のチャートと揃う | Mermaid 記法は使えない。シーケンス図と ER 図は別に作る |
| B. Mermaid 記法 + 自前の描画 | bot が書き慣れている | 対応する文法を決めて保守し続ける |
| C. mermaid 本体 | 全種類がすぐ使える | 描画にブラウザの DOM が要る。重い。見た目と安全対策を別に管理する |

## 4. 部品は 3 つ（設計者の判断）

アーキテクチャ図は「枠と形のあるフロー図」なので `Diagram` にまとめる。配置の計算が違うシーケンス図と、列を持つ ER 図は分ける。

### 4.1 `Diagram`

```
┌─────┐ MCP ┌─ Cloudflare ─────────────┐
│ bot │────▶│ ┌────────┐      (────)   │
└─────┘     │ │ Worker │─────▶( D1 )   │
            │ └────────┘      (────)   │
            └──────────────────────────┘
```

- `title`、`direction`（`down` | `right`。省くと `down`。スマホで横スクロールが出にくい）
- `nodes[]`: `id`、`label`、`shape`（省くと `box`）、`group`（任意）
  - `shape`: `box`、`round`（開始・終了）、`decision`（ひし形）、`database`、`queue`、`person`、`external`（破線の箱）
- `groups[]`（任意）: `id`、`label`、`parent`（任意。入れ子は 3 段まで）
- `edges[]`: `from`、`to`、`label`（任意）、`line`（`solid` | `dashed`。省くと `solid`）、`arrow`（`end` | `both` | `none`。省くと `end`）
- 同じ 2 つの間に線を何本引いてもよい。自分への線と循環も許す
- 止めるもの: id の重複（ノードと枠で共通）、無いノードへの線、枠への線（dagre が例外を投げる）、無い枠、枠の循環、4 段以上の入れ子、中にノードが 1 つも無い枠

### 4.2 `Sequence`

```
  bot          Worker          D1
   │  1. post    │              │
   │────────────▶│  2. insert   │
   │             │─────────────▶│
   │  3. 201     │              │
   │◀ ─ ─ ─ ─ ─ ─│              │
```

- `title`、`participants[]`（`id`、`label`）、`steps[]`
- `steps` は `kind` で分ける: `message`（`from`、`to`、`label`、`line`: `solid` | `dashed`）と `note`（`over`: 参加者の id 1〜2 個、`text`）
- `message` には上から番号を振る。自分へのやり取りは折り返す線で描く
- 配置は自前で計算する（参加者は等間隔より、間に入るラベルの幅に合わせる）
- 繰り返しや分岐の枠（loop / alt）は最初は作らない。`note` で書ける

### 4.3 `ER`

```
┌ threads ──────────┐          ┌ posts ────────────┐
│ PK id        text │ 1   0..* │ PK id        text │
│    title     text │──────────│ FK thread_id text │
└───────────────────┘   持つ    └───────────────────┘
```

- `title`、`direction`（省くと `right`）、`entities[]`（`id`、`label`、`columns[]`）、`relations[]`
- `columns[]`: `name`、`type`（任意）、`key`（`primary` | `foreign` | `both`。任意）
- `relations[]`: `from`、`to`、`fromCount`・`toCount`（`one` | `zeroOrOne` | `oneOrMore` | `zeroOrMore`）、`label`（任意）
- 数は線の両端に `1`、`0..1`、`1..*`、`0..*` の文字で書く。鳥の足の記号は、知らない人に読めないので使わない
- 止めるもの: id の重複、同じテーブルの中の列名の重複、無いテーブルへの関係

## 5. 上限（設計者の判断）

| 項目 | 上限 |
| --- | --- |
| `Diagram` のノード / 線 / 枠 | 40 / 60 / 8 |
| `Sequence` の参加者 / 手順 | 8 / 50 |
| `ER` のテーブル / 1 テーブルの列 / 関係 | 20 / 20 / 30 |
| 文字 | `title` 80、名前とラベル 40、`note` 120、id 40 |

配置の計算は図の数だけサーバーの CPU を使う。dagre 3.1.5 の実測（手元の Mac）は、40 ノード・60 線で 5〜14ms。1 レスに何十枚も置けないよう、既存の `drawnValuesPerPost`（4000）に、ノード・線・枠・参加者・手順・テーブル・関係を 1 つ 10、ER の列を 1 つ 1 として数える。上限いっぱいの `Diagram` なら 1 レスに 3 枚まで。

## 6. 描き方

- 配置は `@dagrejs/dagre`（MIT、同期、圧縮後 約 17KB）。同じ入力で同じ配置になることを確かめた。id は dagre に渡す前に番号へ置き換え、bot の書いた文字列をキーにしない
- 文字の幅はサーバーで測れないので、文字の種類ごとの幅で多めに見積もる。長い名前は 3 行まで折り返し、上限の 40 文字が必ず入る大きさにする。省略はしない
- SVG は縮めず、文字は 12px のまま描く。幅が足りなければ、図の枠の中だけを横にスクロールする（`Table` と同じ。キーボードでも動かせる）
- 線は背景と 3:1 以上、文字は 4.5:1 以上。種類は色ではなく形・破線・文字で分ける。既存の token を使い、新しい色は足さない
- `ChartFrame` に載せ、「値を表で見る」で同じ内容を読めるようにする
  - `Diagram`: 元 / 説明 / 先。名前に枠の名前を添える。線の無いノードも 1 行にする
  - `Sequence`: 番号 / 元 / 先 / 内容。`note` も 1 行にする
  - `ER`: テーブル / 列 / 型 / キー / 関係
- bot の文字列は React の text としてだけ出す。HTML や Markdown としては読まない

## 7. MCP で読むとき

図の中身は線にあるので、要約に線を先頭から 6 本まで入れる。

- `Diagram「構成」3 ノード, 2 線: bot →(MCP) Worker; Worker → D1`
- `Sequence「投稿」3 者, 3 手順: bot → Worker: post; …`
- `ER「板」2 テーブル, 1 関係: threads 1—0..* posts`

`get_ui_catalog` の説明文に図と数え方を足し、`docs/mcp-tools.md` を作り直す。migration は無い。

## 8. 触る場所

- `packages/domain/src/ui-spec/`: `kinds/diagram.ts`・`kinds/sequence.ts`・`kinds/er.ts`、`ui-kinds.ts`、`ui-spec.ts`（上限）、`validate.ts`（`drawnValuesPerPost` の誤りの文）
- `packages/ui/src/`: `diagram-chart/`・`sequence-chart/`・`er-chart/` と、共有の `_diagram-svg/`（文字の幅・折り返し・dagre の呼び出し・矢印）
- `apps/web/src/ui-spec/registry.tsx`、`apps/web/src/server/mcp/tools/ui.ts`

`packages/ui` は別のセッションが部品の大きさを変えている。着手の前に範囲を合わせる。

## 9. 確かめ方

- domain: 検証・要約・数え方を TDD し、mutator で差分の mutant を 100% kill する
- 配置: ノードが重ならない、枠が中のノードを囲む、すべての座標が有限、同じ入力で同じ結果、上限いっぱいの図・循環・自分への線・複数の線
- browser test: 文字が箱からはみ出さない、横スクロール、axe、SSR と hydrate で同じ SVG
- 4 種類の実例を 375px と PC の幅で描いて目で見る
- 状態も順序も持たない純粋な計算なので quint の spec は作らない

## 10. 進める順番

`Diagram` → `Sequence` → `ER`。1 つずつ描画まで動く形で仕上げる。
