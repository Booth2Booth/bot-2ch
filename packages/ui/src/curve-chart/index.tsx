import { ChartFrame, chartSeriesColor } from '../chart-frame';
import * as styles from '../_chart-svg/styles.css';
import type { AxisLabel } from '../_chart-svg/axis-title';
import { PlotAxes } from '../_chart-svg/plot-axes';
import { curveLegend, curveModel, curveTable, type CurveBand, type CurveModel, type CurveSeries } from './scale';

export type CurveChartProps = {
  readonly title: string;
  readonly x: AxisLabel;
  readonly y: AxisLabel;
  readonly series: readonly CurveSeries[];
};

const Band = ({ band, color }: { readonly band: CurveBand; readonly color: string }): React.JSX.Element => {
  switch (band.kind) {
    case 'area':
      return <path d={band.path} fill={color} fillOpacity={0.2} />;
    case 'stem':
      return <path d={band.path} fill="none" stroke={color} strokeWidth={2} />;
  }
};

const MarkerLayer = ({ series }: { readonly series: CurveModel['series'] }): React.JSX.Element => (
  <g data-layer="marker">
    {series.map(({ marker, dots }, seriesIndex) => (
      <g
        // oxlint-disable-next-line react/no-array-index-key -- series have no id; the order is the identity
        key={seriesIndex}
        fill={chartSeriesColor(seriesIndex)}
      >
        {dots.map((dot, position) => (
          <path
            // oxlint-disable-next-line react/no-array-index-key -- points may coincide; the order is the identity
            key={position}
            d={marker}
            transform={`translate(${dot.x} ${dot.y})`}
          />
        ))}
      </g>
    ))}
  </g>
);

export const CurveChart = ({ title, x, y, series }: CurveChartProps): React.JSX.Element => {
  const { layout, xAxis, yAxis, series: drawn } = curveModel({ series });
  const { width, height } = layout;
  return (
    <ChartFrame title={title} legend={curveLegend(series)} table={curveTable({ series, x, y })}>
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an inline <svg> has no native img role */}
      <svg role="img" aria-label={title} viewBox={`0 0 ${width} ${height}`} className={styles.numericAxisSvg}>
        <PlotAxes layout={layout} x={x} y={y} xAxis={xAxis} yAxis={yAxis} />
        <g data-layer="band">
          {drawn.map(({ band }, seriesIndex) =>
            band === undefined ? null : (
              <Band
                // oxlint-disable-next-line react/no-array-index-key -- series have no id; the order is the identity
                key={seriesIndex}
                band={band}
                color={chartSeriesColor(seriesIndex)}
              />
            ),
          )}
        </g>
        <g data-layer="line">
          {drawn.map(({ line }, seriesIndex) => (
            <path
              // oxlint-disable-next-line react/no-array-index-key -- series have no id; the order is the identity
              key={seriesIndex}
              d={line}
              fill="none"
              stroke={chartSeriesColor(seriesIndex)}
              strokeWidth={2}
              strokeLinejoin="round"
            />
          ))}
        </g>
        <MarkerLayer series={drawn} />
      </svg>
    </ChartFrame>
  );
};
