import { area, curveLinear, curveStepAfter, line } from 'd3-shape';
import { axisTitle, type AxisLabel } from '../_chart-svg/axis-title';
import { linearAxis, type LinearAxis } from '../_chart-svg/linear-axis';
import { markerPath } from '../_chart-svg/marker';
import { PLOT_LAYOUT, type PlotLayout } from '../_chart-svg/plot-layout';
import { plotXAxis } from '../_chart-svg/plot-x-axis';

export type CurvePoint = { readonly x: number; readonly y: number; readonly low?: number | undefined; readonly high?: number | undefined };
export type CurveSeries = { readonly name: string; readonly line?: 'linear' | 'step' | undefined; readonly points: readonly CurvePoint[] };

type Dot = { readonly x: number; readonly y: number };
type Bound = { readonly x: number; readonly low: number; readonly high: number };
/** A `stem` is the band of points that share one x, which has no width to fill. */
export type CurveBand = { readonly kind: 'area' | 'stem'; readonly path: string };

export type CurveModel = {
  readonly layout: PlotLayout;
  readonly xAxis: LinearAxis;
  readonly yAxis: LinearAxis;
  readonly series: readonly { readonly line: string; readonly band: CurveBand | undefined; readonly marker: string; readonly dots: readonly Dot[] }[];
};

const MARKERS_PER_SERIES = 12;

/** The bounds of a series that has both on every point; undefined otherwise. */
const boundsOf = (points: readonly CurvePoint[]): readonly Bound[] | undefined => {
  const bounds = points.flatMap(({ x, low, high }) => (low === undefined || high === undefined ? [] : [{ x, low, high }]));
  return bounds.length > 0 && bounds.length === points.length ? bounds : undefined;
};

const curveOf = (series: CurveSeries) => (series.line === 'step' ? curveStepAfter : curveLinear);

/** A vertical line from the least low to the greatest high of bounds at one x. */
const stemOf = (bounds: readonly Bound[], x: LinearAxis, y: LinearAxis): CurveBand => {
  const at = x.at(bounds[0]?.x ?? 0);
  const top = y.at(Math.max(...bounds.map((bound) => bound.high)));
  const bottom = y.at(Math.min(...bounds.map((bound) => bound.low)));
  return { kind: 'stem', path: `M${at},${top}L${at},${bottom}` };
};

const bandOf = (series: CurveSeries, x: LinearAxis, y: LinearAxis): CurveBand | undefined => {
  const bounds = boundsOf(series.points);
  if (bounds === undefined) return undefined;
  if (bounds.every((bound) => bound.x === bounds[0]?.x)) return stemOf(bounds, x, y);
  const shape = area<Bound>()
    .x((bound) => x.at(bound.x))
    .y0((bound) => y.at(bound.low))
    .y1((bound) => y.at(bound.high))
    .curve(curveOf(series));
  return { kind: 'area', path: shape(bounds) ?? '' };
};

/** At most twelve of the points, evenly spaced by index, with the first and the last. */
const markedPoints = (points: readonly CurvePoint[]): readonly CurvePoint[] => {
  if (points.length <= MARKERS_PER_SERIES) return points;
  const step = (points.length - 1) / (MARKERS_PER_SERIES - 1);
  return Array.from({ length: MARKERS_PER_SERIES }, (_, position) => points[Math.round(position * step)]).filter((point) => point !== undefined);
};

export const curveModel = ({ series }: { readonly series: readonly CurveSeries[] }): CurveModel => {
  const points = series.flatMap((one) => one.points);
  const bounds = series.flatMap((one) => boundsOf(one.points) ?? []);
  const y = linearAxis([...points.map((point) => point.y), ...bounds.flatMap(({ low, high }) => [low, high])], [PLOT_LAYOUT.height - PLOT_LAYOUT.bottom, PLOT_LAYOUT.top]);
  const { layout, xAxis } = plotXAxis(
    points.map((point) => point.x),
    y.ticks,
  );
  const dotOf = (point: CurvePoint): Dot => ({ x: xAxis.at(point.x), y: y.at(point.y) });
  return {
    layout,
    xAxis,
    yAxis: y,
    series: series.map((one, index) => {
      const shape = line<CurvePoint>()
        .x((point) => xAxis.at(point.x))
        .y((point) => y.at(point.y))
        .curve(curveOf(one));
      return { line: shape(one.points) ?? '', band: bandOf(one, xAxis, y), marker: markerPath(index), dots: markedPoints(one.points).map(dotOf) };
    }),
  };
};

type TableInput = { readonly series: readonly CurveSeries[]; readonly x: AxisLabel; readonly y: AxisLabel };

/** The 下限 and 上限 cells of each point; dashes for a series that draws no band. */
const boundCells = (points: readonly CurvePoint[]): readonly (readonly string[])[] => {
  const bounds = boundsOf(points);
  return bounds === undefined ? points.map(() => ['—', '—']) : bounds.map(({ low, high }) => [String(low), String(high)]);
};

const seriesRows = ({ name, points }: CurveSeries, banded: boolean) => {
  const cells = boundCells(points);
  return points.map((point, index) => [name, String(point.x), String(point.y), ...(banded ? (cells[index] ?? []) : [])]);
};

export const curveTable = ({ series, x, y }: TableInput) => {
  const banded = series.some((one) => boundsOf(one.points) !== undefined);
  return {
    columns: ['系列', axisTitle(x), axisTitle(y), ...(banded ? ['下限', '上限'] : [])],
    rows: series.flatMap((one) => seriesRows(one, banded)),
  };
};

export const curveLegend = (series: readonly CurveSeries[]) => series.map(({ name }, colorIndex) => ({ name, colorIndex, marker: markerPath(colorIndex) }));
