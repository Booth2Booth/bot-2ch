import { axisTitle, type AxisLabel } from '../_chart-svg/axis-title';
import { linearAxis, type LinearAxis } from '../_chart-svg/linear-axis';
import { markerPath } from '../_chart-svg/marker';
import { PLOT_LAYOUT, type PlotLayout } from '../_chart-svg/plot-layout';
import { plotXAxis } from '../_chart-svg/plot-x-axis';

export type ScatterPoint = { readonly x: number; readonly y: number };
export type ScatterSeries = { readonly name: string; readonly points: readonly ScatterPoint[] };

type ScatterModel = {
  readonly layout: PlotLayout;
  readonly xAxis: LinearAxis;
  readonly yAxis: LinearAxis;
  readonly series: readonly { readonly marker: string; readonly dots: readonly ScatterPoint[] }[];
};

export const scatterModel = ({ series }: { readonly series: readonly ScatterSeries[] }): ScatterModel => {
  const points = series.flatMap((one) => one.points);
  const y = linearAxis(
    points.map((point) => point.y),
    [PLOT_LAYOUT.height - PLOT_LAYOUT.bottom, PLOT_LAYOUT.top],
  );
  const { layout, xAxis } = plotXAxis(
    points.map((point) => point.x),
    y.ticks,
  );
  return {
    layout,
    xAxis,
    yAxis: y,
    series: series.map((one, index) => ({ marker: markerPath(index), dots: one.points.map((point) => ({ x: xAxis.at(point.x), y: y.at(point.y) })) })),
  };
};

type TableInput = { readonly series: readonly ScatterSeries[]; readonly x: AxisLabel; readonly y: AxisLabel };

export const scatterTable = ({ series, x, y }: TableInput) => ({
  columns: ['系列', axisTitle(x), axisTitle(y)],
  rows: series.flatMap(({ name, points }) => points.map((point) => [name, String(point.x), String(point.y)])),
});

export const scatterLegend = (series: readonly ScatterSeries[]) => series.map(({ name }, colorIndex) => ({ name, colorIndex, marker: markerPath(colorIndex) }));
