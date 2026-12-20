import { line } from 'd3-shape';
import { scaleLinear } from 'd3-scale';
import { spanFactor } from '../_chart-svg/span-factor';
import { timeAxis, type TimeAxis } from '../_chart-svg/time-axis';
import { formatZoned } from '../_chart-svg/zone';

export type LinePoint = { readonly t: number; readonly v: number };
export type LineSeries = { readonly name: string; readonly points: readonly LinePoint[] };
type ChartTable = { readonly columns: readonly string[]; readonly rows: readonly (readonly string[])[] };

export const LINE_LAYOUT = { width: 340, height: 220, left: 40, right: 12, top: 12, bottom: 26 } as const;

type LineModel = {
  readonly layout: typeof LINE_LAYOUT;
  readonly xTicks: TimeAxis['ticks'];
  readonly yTicks: readonly { readonly y: number; readonly label: string }[];
  readonly lines: readonly {
    readonly path: string;
    readonly dots: readonly { readonly x: number; readonly y: number }[];
  }[];
};

const extent = (values: readonly number[]): readonly [number, number] => (values.length === 0 ? [0, 1] : [Math.min(...values), Math.max(...values)]);

const widen = ([low, high]: readonly [number, number]): readonly [number, number] => (low === high ? [low - 1, high + 1] : [low, high]);

export const lineModel = ({ series, timeZone }: { readonly series: readonly LineSeries[]; readonly timeZone: string }): LineModel => {
  const { width, height, left, right, top, bottom } = LINE_LAYOUT;
  const points = series.flatMap((one) => one.points);
  const axis = timeAxis({
    timeZone,
    domain: points.length === 0 ? undefined : extent(points.map((point) => point.t)),
    range: [left, width - right],
    bounds: [0, width],
  });
  const [low, high] = widen(extent(points.map((point) => point.v)));
  const factor = spanFactor(low, high);
  const scale = scaleLinear()
    .domain([low * factor, high * factor])
    .range([height - bottom, top])
    .nice(4);
  const y = (value: number): number => scale(value * factor);
  const format = scale.tickFormat(4);
  const path = line<{ readonly x: number; readonly y: number }>()
    .x((dot) => dot.x)
    .y((dot) => dot.y);
  return {
    layout: LINE_LAYOUT,
    xTicks: axis.ticks,
    yTicks: scale.ticks(4).map((tick) => ({ y: scale(tick), label: format(tick / factor) })),
    lines: series.map((one) => {
      const dots = one.points.map((point) => ({ x: axis.x(point.t), y: y(point.v) }));
      return { path: path(dots) ?? '', dots };
    }),
  };
};

export const lineTable = ({ series, timeZone, unit }: { readonly series: readonly LineSeries[]; readonly timeZone: string; readonly unit?: string | undefined }): ChartTable => {
  const instants = [...new Set(series.flatMap((one) => one.points.map((point) => point.t)))].toSorted((a, b) => a - b);
  const valueMaps = series.map((one) => new Map(one.points.map((point) => [point.t, point.v])));
  const suffix = unit === undefined ? '' : ` (${unit})`;
  return {
    columns: ['時刻', ...series.map((one) => `${one.name}${suffix}`)],
    rows: instants.map((instant) => [
      formatZoned(timeZone, instant),
      ...valueMaps.map((values) => {
        const found = values.get(instant);
        return found === undefined ? '—' : String(found);
      }),
    ]),
  };
};

export const lineLegend = (series: readonly LineSeries[]) => series.map((one, colorIndex) => ({ name: one.name, colorIndex }));
