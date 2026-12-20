import { line } from 'd3-shape';
import { scaleLinear } from 'd3-scale';
import { timeAxis } from '../_chart-svg/time-axis';
import { formatZoned } from '../_chart-svg/zone';

export type LinePoint = { readonly t: number; readonly v: number };
export type LineSeries = { readonly name: string; readonly points: readonly LinePoint[] };
type ChartTable = { readonly columns: readonly string[]; readonly rows: readonly (readonly string[])[] };

export const LINE_LAYOUT = { width: 640, height: 240, left: 48, right: 16, top: 12, bottom: 28 } as const;

type LineModel = {
  readonly layout: typeof LINE_LAYOUT;
  readonly xTicks: readonly { readonly x: number; readonly label: string }[];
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
  const axis = timeAxis({ timeZone, domain: extent(points.map((point) => point.t)), range: [left, width - right], count: 5 });
  const y = scaleLinear()
    .domain([...widen(extent(points.map((point) => point.v)))])
    .range([height - bottom, top])
    .nice(4);
  const format = y.tickFormat(4);
  const path = line<LinePoint>()
    .x((point) => axis.x(point.t))
    .y((point) => y(point.v));
  return {
    layout: LINE_LAYOUT,
    xTicks: axis.ticks,
    yTicks: y.ticks(4).map((tick) => ({ y: y(tick), label: format(tick) })),
    lines: series.map((one) => ({
      path: path(one.points) ?? '',
      dots: one.points.map((point) => ({ x: axis.x(point.t), y: y(point.v) })),
    })),
  };
};

export const lineTable = ({ series, timeZone, unit }: { readonly series: readonly LineSeries[]; readonly timeZone: string; readonly unit?: string | undefined }): ChartTable => {
  const instants = [...new Set(series.flatMap((one) => one.points.map((point) => point.t)))].toSorted((a, b) => a - b);
  const suffix = unit === undefined ? '' : ` (${unit})`;
  return {
    columns: ['時刻', ...series.map((one) => `${one.name}${suffix}`)],
    rows: instants.map((instant) => [
      formatZoned(timeZone, instant),
      ...series.map((one) => {
        const found = one.points.find((point) => point.t === instant);
        return found === undefined ? '—' : String(found.v);
      }),
    ]),
  };
};

export const lineLegend = (series: readonly LineSeries[]) => series.map((one, colorIndex) => ({ name: one.name, colorIndex }));
