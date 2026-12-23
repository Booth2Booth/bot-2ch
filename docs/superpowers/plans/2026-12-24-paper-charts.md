# 論文向けのグラフ部品 (Curve / BoxPlot / Interval) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. 自分の Task と「決めたこと」「Global Constraints」を読む。commit はしない（取りまとめ役がする）。

**Goal:** `ui` フェンスで、数値軸の線（誤差の帯つき）・箱ひげ図・点と区間（誤差棒、フォレストプロット）を描けるようにする。

**Architecture:** domain に kind を 3 つ足し、`packages/ui` に chart を 3 つ足して `registry.tsx` でつなぐ。軸の計算は Scatter のものを `_chart-svg/` に移して使い回す。

**Tech Stack:** zod、d3-scale、d3-shape、Panda CSS、vitest（node と browser mode）

**Spec:** `docs/superpowers/specs/2026-12-20-ui-spec-design.md` §5.2 と、この「決めたこと」

## 決めたこと

2026-12-24 に user が選んだもの: 部品は 3 つ（バイオリン図は作らない）、箱ひげは横向き、箱のデータは要約した 5 つの数。残りは設計者の判断。

| kind | props |
| --- | --- |
| Curve | `title`, `x` / `y`: `{label, unit?}`（Scatter と同じ）, `series: [{name, line?: 'linear' \| 'step', points: [{x, y, low?, high?}]}]` |
| BoxPlot | `title`, `unit?`, `boxes: [{label, min, q1, median, q3, max, outliers?: number[]}]` |
| Interval | `title`, `unit?`, `reference?: number`, `rows: [{label, value, low, high}]` |

- **Curve の点は書いた順に結ぶ**。並べ替えない（PR 曲線は x が戻ることがある）。`step` は次の点まで今の値を保つ（`curveStepAfter`。生存曲線と ECDF 用）。省略時は `linear`。
- **帯**は系列の全点に `low` と `high` があるときだけ描く。一部の点だけは断る。`low <= y <= high`。
- **箱**は `min <= q1 <= median <= q3 <= max`（等しくてよい）。ひげは min と max まで。`outliers` は min より小さいか max より大きい値だけ、1 箱 50 個まで。
- **区間**は `low <= value <= high`（等しくてよい）。`reference` は縦の基準線で、軸の範囲に必ず入れる。
- **色だけで伝えない**: Curve は系列ごとに点の形を変え、凡例にも出す。印は系列ごとに多くて 12 個（最初と最後を含めて等間隔）。箱と区間は 1 色で、行の名前で見分ける。どれも値の表を持つ。
- **上限**: `outliersPerBox: 50` を足す。系列は `seriesPerChart`、点は `pointsPerSeries`、箱と行は `barsPerChart`。`drawnValuesPerPost` には Curve は点の数、BoxPlot は箱ごとに 5 + 外れ値の数、Interval は行ごとに 3 を数える。

## Global Constraints

- 既存の kind の props・描画・投稿済みレスの検証結果を変えない。例外は Scatter の横軸で、数字が重なるか、すき間が 3 unit より狭くなるとき（0〜120,000 など）だけ目盛りを間引くこと、名前の左端が切れる不具合を直すため `_chart-svg/truncate.ts` が記号・絵文字・ギリシャ文字・キリル文字・アクセント付きの大文字の幅を実測に合わせて見積もること（長い名前は前より手前で切れることがある）、軸の数字が長くて左端・右端に収まらないときだけ、その側の余白を広げること、1 本の軸の目盛りを同じ書き方（同じ K / M と同じマイナス記号）にそろえること（いずれも 2026-12-24 に user が依頼）。依存は足さない。
- 図の幅は 340 user unit。文字は幅 358px で 11px 以上、viewBox の外に出ない、重ならない。
- 色は `chartSeriesColor` と既存の token だけを使う。
- `any`・`!`・`let`（値が変わらないもの）・`forEach`・IIFE・barrel を使わない。関数は arrow function。コメントは 3 行以内で、名前で伝わらないことだけ。
- テストを先に書き、落ちることを確かめてから実装する。
- tsconfig の `paths`、`.env`、`mutator` skill のファイルに触らない。

## Review Focus

- 値がすべて同じ（箱が幅 0、区間が幅 0、点が 1 つ）→ NaN なしで描く（Task 1・3・4）
- 極端な値（±1.7e308、1e-310、Unix ms のような大きく近い値）→ 目盛りが重ならず、印は図の中に入る（Task 1・3・4）
- 帯・外れ値・基準線が本体より外にある → 軸の範囲に入り、はみ出さない（Task 3・4）
- 40 文字の日本語の名前、50 行 → 名前は省略記号で切り、全文は `<title>` と表に残る（Task 4）
- 500 点 × 8 系列 → 印は 12 個までで、線は全点を通る（Task 3）

---

### Task 1: 軸と行の共通部品 (`packages/ui/src/_chart-svg/`)

**Files:** Create `linear-axis.ts` `axis-title.ts` `marker.ts` `plot-axes.tsx` `row-plot.ts` `row-plot-frame.tsx`（ロジックは隣に `*.test.ts`）。Modify `scatter-chart/scale.ts` `scatter-chart/index.tsx` `scatter-chart/scale.test.ts`。

**Produces:**

```ts
// linear-axis.ts — scatter の axisOf / axisFrom / padded / axisFactor をそのまま移す
export type AxisTick = { readonly at: number; readonly label: string };
export type LinearAxis = { readonly at: (value: number) => number; readonly ticks: readonly AxisTick[]; readonly base: number | undefined };
export const linearAxis: (values: readonly number[], range: readonly [number, number]) => LinearAxis; // 目盛りは 4 本くらい
// axis-title.ts
export type AxisLabel = { readonly label: string; readonly unit?: string | undefined };
export const axisTitle: (axis: AxisLabel) => string;
export const drawnAxisTitle: (axis: AxisLabel, base: number | undefined) => string;
// marker.ts
export const markerPath: (seriesIndex: number) => string;
// plot-layout.ts / plot-x-axis.ts — left と right は最小値。軸の数字が収まらないときだけ、その側を広げる
export const PLOT_LAYOUT: PlotLayout; // { width: 340, height: 252, left: 60, right: 26, top: 26, bottom: 44 }
export const plotXAxis: (values: readonly number[], yTicks: readonly AxisTick[]) => { layout: PlotLayout; xAxis: LinearAxis };
// plot-axes.tsx — Scatter の軸名・目盛り・罫線の描画をそのまま移す
export const PlotAxes: (props: { layout: PlotLayout; x: AxisLabel; y: AxisLabel; xAxis: LinearAxis; yAxis: LinearAxis }) => React.JSX.Element;
// row-plot.ts — 左に名前、下に数値軸。1 行 28、上 8、下 44、名前の幅 92（14 cells で切る）、右 30
export type RowPlotModel = {
  readonly layout: { readonly width: number; readonly height: number; readonly labelX: number; readonly top: number; readonly baseline: number };
  readonly rows: readonly { readonly label: string; readonly fullLabel: string; readonly middle: number }[];
  readonly axis: LinearAxis;
};
export const rowPlot: (input: { labels: readonly string[]; values: readonly number[] }) => RowPlotModel;
// row-plot-frame.tsx — <svg role="img"> と名前（<title> は全文）・縦の罫線・目盛り・軸名「値 (unit) →」を描き、children を上に重ねる
export const RowPlotFrame: (props: { title: string; unit?: string | undefined; model: RowPlotModel; children: ReactNode }) => React.JSX.Element;
```

- [ ] 移動だけの refactor を先にする。`ScatterChart` のテストは import 先のほか変えずに通ること（描画結果も変えない）。
- [ ] `row-plot.test.ts`: 行の数と高さ、`middle` が 28 おき、長い名前が `…` で切れて `fullLabel` に残る、値が 1 つ・±1.7e308・1e-310 と 2e-310 で NaN なし、目盛りが図の中。
- [ ] 目盛りは名前の幅だけ Scatter より狭いので、7 文字の目盛りが重ならないよう `spacedTicks` で間引く（Task 4 の browser test が重なりを見る）。

### Task 2: domain の kind (`packages/domain/src/ui-spec/`)

**Files:** Create `kinds/curve.ts` `kinds/box-plot.ts` `kinds/interval.ts`。Modify `ui-kinds.ts`（末尾に `Curve` `BoxPlot` `Interval` の順で足す）、`ui-spec.ts`（`outliersPerBox: 50` を `rowsPerHeatmap` の次に）、`validate.ts` の文、`kinds.test.ts` `kinds/paper-charts.test.ts` `validate.test.ts`。

検証の文（path は props からの相対）:

| path | message |
| --- | --- |
| `['series', i, 'points']` | `give low and high on every point of a series, or on none` |
| `['series', i, 'points', j]` | `must satisfy low <= y <= high` |
| `['boxes', i]` | `must satisfy min <= q1 <= median <= q3 <= max` |
| `['boxes', i, 'outliers']` | `must be below min or above max` |
| `['rows', i]` | `must satisfy low <= value <= high` |

`validate.ts`: `Table, StackedBar, Scatter, Heatmap, Curve, BoxPlot and Interval draw at most …`

要約（同じ値なら先のもの）:

- `Curve「学習曲線」2 系列 / 6 点, 学習データ × 正解率`
- `BoxPlot「追加した行数」2 箱, 中央値の最大 feat 320`
- `Interval「効果の大きさ」3 区間, 最大 B 1.6 [1.1, 2.3]`

例（`example`）:

- Curve: title 学習曲線、x `{label: 学習データ, unit: 件}`、y `{label: 正解率, unit: %}`、series 学習 `(100,95,93,97) (200,92,90,94) (400,90,89,91)`、検証 `(100,60,54,66) (200,68,64,72) (400,74,72,76)`（順に x, y, low, high）
- BoxPlot: title 追加した行数、unit 行、feat `3,124,320,631,1390` outliers `[2100, 3400]`、fix `1,31,66,130,278`
- Interval: title 効果の大きさ、unit オッズ比、reference 1、A `0.9 [0.7, 1.2]`、B `1.6 [1.1, 2.3]`、全体 `1.2 [1, 1.5]`

description:

- Curve: `Line chart with a numeric x axis, for learning curves, ROC or PR curves, and any y against x. Points are joined in the given order. Give low and high on every point of a series to draw an error band. Set line to "step" for survival curves and ECDFs. Use Line for values over time.`
- BoxPlot: `Horizontal box plots of five-number summaries, one box per label. Use to compare distributions. Compute min, q1, median, q3 and max yourself; the whiskers end at min and max, so put values beyond them in outliers. If a whisker would end inside the box, use q1 or q3 for it.`
- Interval: `A point with its interval on each row: means with error bars, or a forest plot of estimates with confidence intervals. Say in the title what the interval is, such as 95% CI. Optional reference draws a vertical line to compare with, such as 0 or 1.`

- [ ] 順序の検査は、`<=` ごとに「等しい（通る）」と「1 つ逆（断る）」の両方をテストする。帯は `low` だけ・`high` だけ・2 点目だけ無し、も断る。外れ値は min・max と等しい（断る）、外側（通る）、50 個（通る）、51 個（断る）。
- [ ] `drawnValues` は `validate.test.ts` の表に 3 行足す（上限ちょうどは通り、1 要素多いと断る）。
- [ ] `pnpm mutate` で、変えた行の mutant を残さない。

### Task 3: CurveChart (`packages/ui/src/curve-chart/`)

**Consumes:** Task 1 の `linearAxis` `PlotAxes` `PLOT_LAYOUT` `markerPath` `AxisLabel` `axisTitle`

**Produces:** `CurveChart: (props: { title: string; x: AxisLabel; y: AxisLabel; series: readonly CurveSeries[] })`、`CurveSeries = { name: string; line?: 'linear' | 'step' | undefined; points: readonly { x: number; y: number; low?: number | undefined; high?: number | undefined }[] }`。`scale.ts` に `curveModel` `curveLegend` `curveTable`。

- [ ] `scale.test.ts`: 書いた順に結ぶ、`step` の path が水平 → 垂直の順に折れる、帯が軸の範囲に入る、帯の無い系列は帯の path が無い、500 点でも印は 12 個で最初と最後を含む、12 点以下なら全点に印、±1.7e308 と 1 点で NaN なし、表は帯のある図だけ `下限` `上限` の列を持ち、帯の無い系列の行は `—`。
- [ ] `index.tsx`: 帯（系列の色、`fillOpacity` 0.2）→ 線（太さ 2）→ 印の順に描く。帯はすべての線より後ろ。
- [ ] `curve-chart.browser.test.tsx`: 凡例の印が図の印と同じ、長い軸名と Unix ms で文字がはみ出さず重ならない（`textsOutside` `overlappingTexts`）。

### Task 4: BoxPlotChart と IntervalChart (`packages/ui/src/box-plot-chart/` `packages/ui/src/interval-chart/`)

**Consumes:** Task 1 の `rowPlot` `RowPlotFrame`

**Produces:** `BoxPlotChart: (props: { title; unit?; boxes: readonly { label; min; q1; median; q3; max; outliers?: readonly number[] | undefined }[] })`、`IntervalChart: (props: { title; unit?; reference?: number | undefined; rows: readonly { label; value; low; high }[] })`。それぞれ `scale.ts` に model と table。

- [ ] 箱: 高さ 16、箱の塗りは `chartSeriesColor(0)`、中央値は塗りの上で見分けられる線（`text.onAccent`）、ひげの端に縦線、外れ値は塗らない丸。幅 0 の箱でも中央値の線が見える。
- [ ] 区間: 線と両端の縦線、値は 8 × 8 の四角。基準線は破線で全行を貫く。
- [ ] 表: 箱は `項目 最小 第1四分位 中央値 第3四分位 最大 外れ値`（無ければ `—`、複数は `, ` 区切り）、区間は `項目 値 下限 上限`。`unit` があれば数の列名に ` (unit)` を付ける。凡例は、区間に基準線があるときの「基準 N」だけ。
- [ ] browser test: 40 文字の名前・7 文字の目盛り・外れ値だけ遠い・基準線だけ遠い、で文字がはみ出さず重ならず、図形が viewBox の中にある。50 行でも描ける。

### Task 5: つなぎ込みと文書

**Files:** `packages/ui/src/_chart-svg/chart-text.browser.test.tsx`（3 つ足す）、`apps/web/src/ui-spec/registry.tsx`、`ui-fence/ui-fence.test.tsx`（`DRAWN_AS_SVG`）、`ui-fence/ui-fence.browser.test.tsx`（`DRAWN`）、`server/mcp/tools/ui.ts` の説明、`server/mcp/tools/ui.test.ts`（`outliers_per_box: 50`）、`__snapshots__/tools-list.json`、`docs/mcp-tools.md`（`pnpm docs:tools`）、設計書 §5.2、`ui-fence/chart-font.browser.test.tsx`（LINE Seed JP での重なりとはみ出し）、`scripts/lib/push-gate.ts`（`apps/web/src/ui-spec/` で web-browser を動かす）。

- [ ] `pnpm -F @bot-2ch/ui build` を先に実行する（`ui:ensure` は dist があると作り直さない）。`package.json` の exports は build が書く。
- [ ] テストを先に直し、`registry.tsx` に renderer が無い状態で落ちることを確かめてから足す。
- [ ] 最後に `pnpm lint && pnpm typecheck && pnpm test`、`pnpm -F @bot-2ch/ui test:browser`、web の browser test、`pnpm mutate`。
