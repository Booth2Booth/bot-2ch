import { scaleLinear } from 'd3-scale';
import { symbol, symbolCircle, symbolCross, symbolDiamond, symbolSquare, symbolStar, symbolTriangle, symbolWye, type SymbolType } from 'd3-shape';
import { compactValue, tickLabels } from '../_chart-svg/compact-number';
import { spanFactor } from '../_chart-svg/span-factor';
import { cellsOf, truncateLabel } from '../_chart-svg/truncate';

export type ScatterPoint = { readonly x: number; readonly y: number };
export type ScatterSeries = { readonly name: string; readonly points: readonly ScatterPoint[] };
export type ScatterAxis = { readonly label: string; readonly unit?: string | undefined };

const LAYOUT = { width: 340, height: 252, left: 60, right: 26, top: 26, bottom: 44 } as const;
const TICKS = 4;
const MARKER_AREA = 48;

const triangleDown: SymbolType = {
  draw: (context, size) => {
    const y = -Math.sqrt(size / (Math.sqrt(3) * 3));
    context.moveTo(0, -y * 2);
    context.lineTo(-Math.sqrt(3) * y, y);
    context.lineTo(Math.sqrt(3) * y, y);
    context.closePath();
  },
};

const MARKERS: readonly SymbolType[] = [symbolCircle, symbolSquare, symbolTriangle, symbolDiamond, symbolCross, symbolStar, symbolWye, triangleDown];

/** The outline of a series' marker around 0,0: a shape of its own for each of the eight series. */
export const markerPath = (seriesIndex: number): string => symbol(MARKERS[seriesIndex % MARKERS.length] ?? symbolCircle, MARKER_AREA)() ?? '';

type Tick = { readonly at: number; readonly label: string };

type ScatterModel = {
  readonly layout: typeof LAYOUT;
  readonly xTicks: readonly Tick[];
  readonly yTicks: readonly Tick[];
  /** What to add to the tick labels to read a value, when they are distances. */
  readonly xBase: number | undefined;
  readonly yBase: number | undefined;
  readonly series: readonly { readonly marker: string; readonly dots: readonly ScatterPoint[] }[];
};

type Axis = { readonly at: (value: number) => number; readonly ticks: readonly Tick[]; readonly base: number | undefined };
type Span = readonly [low: number, high: number];

const TINY_SPAN = 1e-290;
const ENLARGE = 2 ** 200;
/** What to multiply a span by so that d3 can divide it into ticks: one near the smallest double has infinitely many steps to it. */
const axisFactor = ([low, high]: Span): number => (high > low && high - low < TINY_SPAN ? ENLARGE : spanFactor(low, high));

/** The axis over `span`, for values measured from `base`. No labels when two ticks would read the same. */
const axisFrom = (base: number, span: Span, range: Span) => {
  const factor = axisFactor(span);
  const exact = scaleLinear()
    .domain(span.map((end) => end * factor))
    .range(range);
  // Rounding a range wider than the largest double outwards would pass it.
  const scale = factor < 1 ? exact : exact.nice(TICKS);
  const ticks = scale.ticks(TICKS);
  const labels = tickLabels(
    ticks.map((tick) => tick / factor),
    factor === 1 ? scale.tickFormat(TICKS) : compactValue,
  );
  return { at: (value: number) => scale((value - base) * factor), positions: ticks.map((tick) => scale(tick)), labels };
};

const padded = ([least, most]: Span): Span => (least === most ? [least - 1, most + 1] : [least, most]);

/** Large values close to each other (Unix ms over minutes) are labelled by their distance from the least one, the `base`. */
const axisOf = (values: readonly number[], range: Span): Axis => {
  const [least, most] = [Math.min(...values), Math.max(...values)];
  const whole = axisFrom(0, padded([least, most]), range);
  const base = whole.labels === undefined ? least : undefined;
  const { at, positions, labels = [] } = base === undefined ? whole : axisFrom(base, padded([0, most - base]), range);
  return { at, base, ticks: positions.map((position, index) => ({ at: position, label: labels[index] ?? '' })) };
};

export const scatterModel = ({ series }: { readonly series: readonly ScatterSeries[] }): ScatterModel => {
  const points = series.flatMap((one) => one.points);
  const x = axisOf(
    points.map((point) => point.x),
    [LAYOUT.left, LAYOUT.width - LAYOUT.right],
  );
  const y = axisOf(
    points.map((point) => point.y),
    [LAYOUT.height - LAYOUT.bottom, LAYOUT.top],
  );
  return {
    layout: LAYOUT,
    xTicks: x.ticks,
    yTicks: y.ticks,
    xBase: x.base,
    yBase: y.base,
    series: series.map((one, index) => ({ marker: markerPath(index), dots: one.points.map((point) => ({ x: x.at(point.x), y: y.at(point.y) })) })),
  };
};

export const axisTitle = ({ label, unit }: ScatterAxis): string => (unit === undefined ? label : `${label} (${unit})`);

const AXIS_TITLE_CELLS = 48;

/** The title drawn on the axis, which says where its ticks count from; a long label is cut, the base never is. */
export const drawnAxisTitle = (axis: ScatterAxis, base: number | undefined): string => {
  const suffix = base === undefined ? '' : `・${base} からの差`;
  return `${truncateLabel(axisTitle(axis), AXIS_TITLE_CELLS - cellsOf(suffix))}${suffix}`;
};

type TableInput = { readonly series: readonly ScatterSeries[]; readonly x: ScatterAxis; readonly y: ScatterAxis };

export const scatterTable = ({ series, x, y }: TableInput) => ({
  columns: ['系列', axisTitle(x), axisTitle(y)],
  rows: series.flatMap(({ name, points }) => points.map((point) => [name, String(point.x), String(point.y)])),
});

export const scatterLegend = (series: readonly ScatterSeries[]) => series.map(({ name }, colorIndex) => ({ name, colorIndex, marker: markerPath(colorIndex) }));
