# 図の部品 (Diagram / Sequence / ER) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. 自分の Task と Global Constraints・Review Focus・spec を読む。commit は取りまとめ役がする。

**Goal:** `ui` フェンスで、フロー・アーキテクチャ図、シーケンス図、ER 図を描けるようにする。

**Architecture:** `packages/ui` に共有の `_diagram-svg/`（文字の見積もり・折り返し・dagre の呼び出し・矢印）と図の部品を 3 つ置く。domain に kind を 3 つ足し、`registry.tsx` でつなぐ。registry は全 kind の描画を型で求めるので、図ごとに「UI → kind → 配線」の順で 1 つの Task に入れる。

**Tech Stack:** zod、`@dagrejs/dagre` 3.1.5、Panda CSS、vitest（node と browser mode）、mutator

**Spec:** `docs/superpowers/specs/2026-12-24-ui-diagram-design.md`

## Global Constraints

- 既存の kind の props・描画・検証結果・`packages/ui` の既存の部品を変えない。足す依存は `@bot-2ch/ui` の `@dagrejs/dagre` だけ。
- 配置は純粋関数で、同じ入力から同じ結果を出す。DOM で測らない。サーバーと hydrate で同じ SVG になる。
- 文字は 12px のまま。SVG の `width` と `height` に user unit と同じ px を入れ、縮めない。入らない幅は図の中で横スクロールする（`tabIndex={0}` と名前の付いた `section`。`data-table` と同じ形）。
- 名前とラベルは省略しない。空白の連続は 1 つにまとめて折り返す。
- 色は既存の token だけ。種類は形・破線・文字で分け、色だけで伝えない。線は 3:1 以上、文字は 4.5:1 以上。
- bot の id をオブジェクトのキーや SVG の `id` に使わない（添字に置き換える）。SVG の marker の `id` は `useId` から作る。
- 上限: ノード 40、線 60、枠 8（入れ子 3 段）、参加者 8、手順 50、テーブル 20、列 20、関係 30。`title` 80、名前とラベル 40、`note` 120、id 40 文字。
- `drawnValuesPerPost`: ノード・線・枠・参加者・手順・テーブル・関係は 1 つ 10、ER の列は 1 つ 1。
- `any`・`!`・`forEach`・IIFE・barrel を使わない。arrow function。コメントは 3 行以内。
- テストは先に書き、落ちることを確かめる。`nice -n 10`、workers は 2。`packages/ui` の browser テストは変えたファイルだけ回す。

## 確かめ方の優先順位（2026-12-24 に user が示した）

quint や mutator より、e2e が通ることを優先する。

- 図の部品は、e2e が通ったら完成とする: MCP の `post` で投稿 → サーバーの HTML に図がある → Chromium で開いて hydrate したあとも図が正しい
- quint の spec は作らない。mutator は開発の途中では回さず、push gate が求める分だけにする。等価な mutant や効果の薄い生き残りのために、実装を曲げない

## Review Focus

- id が `__proto__`・`constructor`・空白入り → 普通の id と同じに描く（Task 1・3）
- 絵文字の連結（👨‍👩‍👧）・改行・長い英単語のラベル → 文字を壊さず箱に収まる（Task 1）
- 線の無い図、ノード 1 つ、つながっていない塊、循環、自分への線、同じ組の複数の線 → 例外も NaN も無く、ラベルが重ならない（Task 1・2）
- 3 段に入れ子にした枠と、隣り合う枠 → 枠は子を囲み、見出しはノードや別の見出しに重ならない（Task 1・2）
- 上限いっぱいの図が 1 レスに 3 枚 → 通る。4 枚 → 投稿を止め、誤りの文が図も挙げる（Task 3）

---

### Task 1: 共有の配置 (`packages/ui/src/_diagram-svg/`)

**Files:** Create `wrap-label.ts`・`wrap-label.test.ts`・`graph-layout.ts`・`graph-layout.test.ts`、Modify `packages/ui/package.json`（`pnpm --filter @bot-2ch/ui add @dagrejs/dagre@3.1.5`）

**Produces:**

```ts
export const LINE_HEIGHT = 16;
export const estimateWidth: (text: string) => number;              // 12px の文字の幅を多めに見積もる
export type TextBlock = { readonly lines: readonly string[]; readonly width: number; readonly height: number };
export const wrapLabel: (label: string, maxWidth?: number) => TextBlock;   // 既定 168
export type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }; // 左上
export type Point = { readonly x: number; readonly y: number };
export type GraphInput = {
  readonly direction: 'down' | 'right';
  readonly nodes: readonly { readonly width: number; readonly height: number; readonly group?: number | undefined }[];
  readonly groups: readonly { readonly titleWidth: number; readonly titleHeight: number; readonly parent?: number | undefined }[];
  readonly edges: readonly { readonly from: number; readonly to: number; readonly label?: { readonly width: number; readonly height: number } | undefined }[];
};
export type GraphLayout = {
  readonly width: number; readonly height: number;
  readonly nodes: readonly Box[]; readonly groups: readonly Box[];
  readonly edges: readonly { readonly points: readonly Point[]; readonly label?: Box | undefined }[];
};
export const layoutGraph: (input: GraphInput) => GraphLayout;
```

- [ ] `wrap-label.test.ts`: 40 個の `あ` は 3 行以内・各行 168 以下、40 個の `W` も各行 168 以下、行をつなぐと元の文字に戻る（空白はまとめたあと）、英文は単語の間で折る、168 より長い 1 単語は途中で折る、`👨‍👩‍👧` は分けない（`Intl.Segmenter`）、`"a\n b"` は `a b`、空白だけなら 1 行の空文字
- [ ] `graph-layout.test.ts`: 固定の seed の擬似乱数で作る 100 個の図（ノード 1〜40、線 0〜60、枠 0〜8、3 段まで、両方の向き）について次を確かめる
  - 座標がすべて有限で、0 以上・`width` / `height` 以内（線の点とラベルを含む）
  - ノード同士が重ならない。ノードは属する枠の中、子の枠は親の枠の中、親子でない枠は重ならない
  - 枠の上端 `titleHeight` の帯に、中のノードも子の枠も入らない。枠の幅は `titleWidth` 以上
  - ラベルの箱はノードにも別のラベルにも重ならない
  - 2 回呼ぶと `toEqual` で等しい
- [ ] 個別のテスト: ノード 1 つで線なし、a→b→a、a→a（点が 3 つ以上）、a→b を 3 本（3 本の点列がすべて違う）、`direction: 'right'` は a→b で b の x が大きく、`'down'` は y が大きい
- [ ] 落ちることを確かめてから実装する。dagre は `compound: true, multigraph: true`、キーは添字から作る。枠の見出しの分は dagre が知らないので、間隔（`ranksep` / `nodesep`）か、計算後のずらしで確保する。どちらでも上のテストを通すこと
- [ ] 確認: `nice -n 10 pnpm exec vitest run packages/ui/src/_diagram-svg --maxWorkers=2` が通る

### Task 2: `DiagramChart` (`packages/ui/src/diagram-chart/`)

**Files:** Create `index.tsx`・`styles.css.ts`・`model.ts`・`model.test.ts`・`diagram-chart.browser.test.tsx`、`_diagram-svg/diagram-frame.tsx`（横スクロールの枠と `<svg role="img">`）・`_diagram-svg/arrow-marker.tsx`・`_diagram-svg/text-lines.tsx`・`_diagram-svg/styles.css.ts`、Modify `package.json` の `exports`

**Consumes:** Task 1 の全部、`ChartFrame`

**Produces:**

```ts
export type DiagramShape = 'box' | 'round' | 'decision' | 'database' | 'queue' | 'person' | 'external';
export type DiagramChartProps = {
  readonly title: string;
  readonly direction?: 'down' | 'right' | undefined;
  readonly nodes: readonly { readonly id: string; readonly label: string; readonly shape?: DiagramShape | undefined; readonly group?: string | undefined }[];
  readonly groups?: readonly { readonly id: string; readonly label: string; readonly parent?: string | undefined }[] | undefined;
  readonly edges: readonly { readonly from: string; readonly to: string; readonly label?: string | undefined; readonly line?: 'solid' | 'dashed' | undefined; readonly arrow?: 'end' | 'both' | 'none' | undefined }[];
};
export const diagramTable: (props: DiagramChartProps) => ChartFrameProps['table'];
// DiagramFrame: { title, width, height, children }。Task 4・5 も使う
```

- [ ] `model.test.ts`: 表の列は `元`・`説明`・`先`。枠の中のノードは `Worker（Cloudflare）`。`both` は説明に `（双方向）`、`none` は `（向きなし）` を添える。線の無いノードは `[名前, '', '']` の 1 行。形ごとの大きさは文字の塊が図形の内側に必ず入る（ひし形は `w/W + h/H <= 1`）。id が `__proto__` と `constructor` のノード 2 つと線 1 本で、表と配置が普通の id と同じ
- [ ] `diagram-chart.browser.test.tsx`: 7 つの形それぞれで 40 文字の日本語と 40 個の `W` の `<text>` が `getBBox` で図形に収まる。`textsOutside` と `overlappingTexts` が空。`external` と `dashed` は `strokeDasharray` が `none` でない。矢印は `end` で終わりだけ、`both` で両端、`none` で無し。同じページに 2 枚描いて marker の `id` が重ならない。375px の幅で SVG の描画幅が `width` 属性と同じで、枠が横に動く。axe の違反 0（`move-dialog.browser.test.tsx` の書き方に合わせる）。線は `border` 系の token で 3:1 を満たすものを選び、比をテストする（`preset.test.ts` のやり方）
- [ ] 落ちることを確かめてから実装し、`pnpm --filter @bot-2ch/ui build` のあと `exports.test.ts` を通す

### Task 3: `Diagram` の kind と配線

**Files:** Create `packages/domain/src/ui-spec/kinds/diagram.ts`・`kinds/diagram.test.ts`、Modify `ui-spec.ts`・`ui-kinds.ts`・`validate.ts`・`kinds.test.ts`・`validate.test.ts`、`apps/web/src/ui-spec/registry.tsx`、`apps/web/src/server/mcp/tools/ui.ts` とその test・snapshot、`ui-fence.test.tsx`・`ui-fence.browser.test.tsx`（部品の数や例を並べている所）

**Produces:** `UI_LIMITS` に `nodesPerDiagram: 40`・`edgesPerDiagram: 60`・`groupsPerDiagram: 8`・`groupDepth: 3`、`export const VALUES_PER_DIAGRAM_ITEM = 10`、`diagramIDSchema`（1〜40 文字）、`diagramKind`

- [ ] `diagram.test.ts`: 上限ちょうどは通り、1 つ超えると落ちる。誤りは path と文を固定する

| 入力 | path | message |
| --- | --- | --- |
| ノードか枠の id が重複 | `nodes.1.id` / `groups.0.id` | `id "a" is used twice` |
| 線の先が無い | `edges.0.to` | `unknown node "x"` |
| 線の先が枠 | `edges.0.to` | `"g" is a group; connect nodes` |
| 無い枠 | `nodes.0.group` / `groups.0.parent` | `unknown group "x"` |
| 枠の循環 | `groups.0.parent` | `groups must not contain each other in a cycle` |
| 4 段の入れ子 | `groups.3.parent` | `groups nest at most 3 deep` |
| 空の枠（子の枠にも無い） | `groups.0` | `a group needs at least one node` |

- [ ] 要約: `Diagram「構成」3 ノード, 2 線: bot →(MCP) Worker; Worker → D1`。`both` は `↔`、`none` は `—`。線が無ければ `: ` 以降を付けない。7 本目からは `; ほか N 線`。`drawnValues` は（ノード + 線 + 枠）× 10
- [ ] `validate.test.ts`: 上限いっぱいの `Diagram`（1080）3 枚は通り、4 枚は落ちる。誤りの文の部品名の並びに `Diagram` を足す
- [ ] 例は spec §4.1 の図（bot → Worker → D1、枠 Cloudflare）。description は英語で、`Use Line or Bar for numbers` と、線は枠ではなくノードにつなぐことを書く
- [ ] e2e（`pnpm smoke` を広げる）: `scripts/smoke/diagrams.ts` を作り、`smoke.ts` から呼ぶ。Task 4・5 は例を 1 つ足すだけで済む形にする
  - 例を MCP の `post` で投稿し、`read_thread` が `[ui: Diagram「…」` の要約を返す。無いノードへの線は `VALIDATION_FAILED` になり、レスが増えない
  - スレのページの HTML に、図の題名と全ノードの名前が `<svg>` の中にある（JS なしで読める）
  - Playwright の Chromium で 375px と 1280px の幅で開く。console の error・page error・hydrate の警告が 0、「この図は表示できませんでした」が無い、題名の `role="img"` が見える、文字が重ならず図からはみ出さない、ページ全体は横に動かず図の枠だけが動く
  - 幅ごとのスクリーンショットを `apps/web/.cloudflare/smoke-shots/`（git に入れない）に残す。取りまとめ役が目で見る
  - ブラウザは `packages/ui` と同じ版の `playwright` を使う。root の devDependencies に足してよい
- [ ] 確認: `pnpm typecheck`・変えたテスト・`pnpm smoke` が通る

### Task 4: `Sequence`（UI → kind → 配線）

**Files:** Create `packages/ui/src/sequence-chart/`（`index.tsx`・`model.ts`・`styles.css.ts`・テスト 2 つ）、`packages/domain/src/ui-spec/kinds/sequence.ts`・`sequence.test.ts`、Modify Task 3 と同じ配線の各所

**Produces:** `SequenceChart`、`sequenceKind`、`UI_LIMITS.participantsPerSequence: 8`・`stepsPerSequence: 50`

```ts
type SequenceStep =
  | { readonly kind: 'message'; readonly from: string; readonly to: string; readonly label: string; readonly line?: 'solid' | 'dashed' | undefined }
  | { readonly kind: 'note'; readonly over: readonly string[]; readonly text: string };   // over は 1〜2 個
export type SequenceChartProps = { readonly title: string; readonly participants: readonly { readonly id: string; readonly label: string }[]; readonly steps: readonly SequenceStep[] };
```

- [ ] `model.test.ts`: 手順の y は必ず増え、前の手順のラベルと重ならない。隣の参加者とのやり取りのラベルは 2 本の縦線の間に入る。離れた参加者へのやり取りも、間の幅の合計に入る。右端の参加者の自分へのやり取りと note も `width` の内側。番号は `message` だけに 1 から振る。表は `番号`・`元`・`先`・`内容`、note は `['', 対象を ' と ' でつなぐ, '', 本文]`
- [ ] browser: 8 者 50 手順・40 文字のラベル・120 文字の note で `textsOutside` と `overlappingTexts` が空、`dashed` の線、自分への折り返し線、axe
- [ ] e2e: `diagrams.ts` に例を足し、`pnpm smoke` を通す
- [ ] domain: 重複 id は `id "a" is used twice`、無い参加者は `unknown participant "x"`、`over` に同じ id 2 つは `name two different participants`。要約 `Sequence「投稿」3 者, 3 手順: bot → Worker: post; …` は `message` を先頭 6 本、残りは `; ほか N 件`。手順の数は note も含む。`drawnValues` は（参加者 + 手順）× 10

### Task 5: `ER`（UI → kind → 配線）

**Files:** Create `packages/ui/src/er-chart/`（Task 4 と同じ構成）、`packages/domain/src/ui-spec/kinds/er.ts`・`er.test.ts`、Modify 同じ配線の各所

**Produces:** `ERChart`、`erKind`（type は `ER`）、`UI_LIMITS.entitiesPerER: 20`・`columnsPerEntity: 20`・`relationsPerER: 30`

```ts
type Count = 'one' | 'zeroOrOne' | 'oneOrMore' | 'zeroOrMore';   // 1, 0..1, 1..*, 0..*
export type ERChartProps = {
  readonly title: string; readonly direction?: 'down' | 'right' | undefined;
  readonly entities: readonly { readonly id: string; readonly label: string; readonly columns: readonly { readonly name: string; readonly type?: string | undefined; readonly key?: 'primary' | 'foreign' | 'both' | undefined }[] }[];
  readonly relations: readonly { readonly from: string; readonly to: string; readonly fromCount: Count; readonly toCount: Count; readonly label?: string | undefined }[];
};
```

- [ ] `model.test.ts`: 列の行はキー（`PK`・`FK`・`PK FK`）・名前・型の 3 つの欄で、欄の幅は一番長い値で決まる。数の文字は線の端の近くに置き、テーブルの箱にも別の数にも重ならない（同じ組に 3 本、自分への関係を含む）。表は `テーブル`・`列`・`型`・`キー`・`関係`。関係は `['threads', '', '', '', '1—0..* posts（持つ）']` の行にする
- [ ] browser: 20 列・40 文字の列名と型、`textsOutside` と `overlappingTexts` が空、axe
- [ ] e2e: `diagrams.ts` に例を足し、`pnpm smoke` を通す
- [ ] domain: 列は 1 個以上。重複 id は `id "a" is used twice`、同じテーブルの列名の重複は `column "id" is used twice`、無いテーブルは `unknown entity "x"`。要約 `ER「板」2 テーブル, 1 関係: threads 1—0..* posts`、7 本目から `; ほか N 関係`。`drawnValues` は（テーブル + 関係）× 10 + 列の数

### Task 6: 説明と仕上げ

1 機能ずつ review に通して本番に出す（2026-12-24 に変更）。順番は e2e → Sequence → Diagram → ER。機能ごとに、main の取り込み → 一覧と説明文の食い違いを直す → review → smoke → mutator → ship → PR（squash しない）→ merge → 全件テスト → デプロイ → 本番の `get_ui_catalog` で確認、の順で進める。下の項目は、それぞれの機能の中で行う。

- [ ] `get_ui_catalog` の説明に diagrams・数え方を足し、`pnpm docs:tools` で `docs/mcp-tools.md` を作り直す。snapshot も更新する
- [ ] `ui-kinds-hydration.browser.test.tsx` が新しい 3 つを回すことを確かめる（回さなければ足す）
- [ ] 元の設計書 §5.2 に「2026-12-24 に足した図の部品」を 1 節足し、spec へつなぐ
- [ ] e2e に、4 種類の実例（この repo の構成、投稿の流れ、D1 の表）を 1 つのスレに入れた確認を足し、スクリーンショットを目で見る
- [ ] `pnpm lint && pnpm typecheck && pnpm exec vitest run --changed origin/main`
- [ ] mutator は push gate が求める分だけ、リソース管理のセッションに申請してから回す。e2e が通ったあとの最後の作業にする
- [ ] ブランチ全体を新しい reviewer に見せ、指摘を直す
