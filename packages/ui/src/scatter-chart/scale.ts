import { scaleLinear } from 'd3-scale';
import { symbol, symbolCircle, symbolCross, symbolDiamond, symbolSquare, symbolStar, symbolTriangle, symbolWye, type SymbolType } from 'd3-shape';
import { tickLabels } from '../_chart-svg/compact-number';
import { spanFactor } from '../_chart-svg/span-factor';

export type ScatterPoint = { readonly x: number; readonly y: number };
export type ScatterSeries = { readonly name: string; readonly points: readonly ScatterPoint[] };
export type ScatterAxis = { readonly label: string; readonly unit?: string | undefined };

const LAYOUT = { width: 340, height: 250, left: 52, right: 24, top: 26, bottom: 42 } as const;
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
  readonly series: readonly { readonly marker: string; readonly dots: readonly ScatterPoint[] }[];
};

type Axis = { readonly at: (value: number) => number; readonly ticks: readonly Tick[] };

const axisOf = (values: readonly number[], range: readonly [number, number]): Axis => {
  const [least, most] = [Math.min(...values), Math.max(...values)];
  const [low, high] = least === most ? [least - 1, most + 1] : [least, most];
  const factor = spanFactor(low, high);
  const base = scaleLinear()
    .domain([low * factor, high * factor])
    .range(range);
  // Rounding a range this wide outwards would pass the largest double.
  const scale = factor === 1 ? base.nice(TICKS) : base;
  const ticks = scale.ticks(TICKS);
  const labels = tickLabels(
    ticks.map((tick) => tick / factor),
    scale.tickFormat(TICKS),
  );
  return { at: (value) => scale(value * factor), ticks: ticks.map((tick, index) => ({ at: scale(tick), label: labels[index] ?? '' })) };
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
    series: series.map((one, index) => ({ marker: markerPath(index), dots: one.points.map((point) => ({ x: x.at(point.x), y: y.at(point.y) })) })),
  };
};

export const axisTitle = ({ label, unit }: ScatterAxis): string => (unit === undefined ? label : `${label} (${unit})`);

type TableInput = { readonly series: readonly ScatterSeries[]; readonly x: ScatterAxis; readonly y: ScatterAxis };

export const scatterTable = ({ series, x, y }: TableInput) => ({
  columns: ['系列', axisTitle(x), axisTitle(y)],
  rows: series.flatMap(({ name, points }) => points.map((point) => [name, String(point.x), String(point.y)])),
});

export const scatterLegend = (series: readonly ScatterSeries[]) => series.map(({ name }, colorIndex) => ({ name, colorIndex, marker: markerPath(colorIndex) }));
