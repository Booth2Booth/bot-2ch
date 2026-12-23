import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { BoxPlotChart } from '../box-plot-chart';
import { CurveChart } from '../curve-chart';
import { HeatmapChart } from '../heatmap-chart';
import { IntervalChart } from '../interval-chart';
import { PieChart } from '../pie-chart';
import { ScatterChart } from '../scatter-chart';
import { StackedBarChart } from '../stacked-bar-chart';
import '../_test/styles.css';

const CHARTS = {
  pie: <PieChart title="図" slices={[{ label: 'a', value: 1 }]} />,
  stacked: <StackedBarChart title="図" series={['a']} bars={[{ label: 'b', values: [3] }]} />,
  scatter: <ScatterChart title="図" x={{ label: 'x' }} y={{ label: 'y' }} series={[{ name: 'a', points: [{ x: 1, y: 2 }] }]} />,
  heatmap: <HeatmapChart title="図" columns={['a']} rows={[{ label: 'b', values: [1] }]} />,
  curve: <CurveChart title="図" x={{ label: 'x' }} y={{ label: 'y' }} series={[{ name: 'a', points: [{ x: 1, y: 2 }] }]} />,
  boxPlot: <BoxPlotChart title="図" boxes={[{ label: 'b', min: 1, q1: 2, median: 3, q3: 4, max: 5 }]} />,
  interval: <IntervalChart title="図" rows={[{ label: 'b', value: 2, low: 1, high: 3 }]} />,
};

describe('chart text at phone width', () => {
  it.each(Object.entries(CHARTS))('is at least 11px in the %s chart', async (_name, chart) => {
    await page.viewport(390, 800);
    // oxlint-disable-next-line react/forbid-dom-props -- the test fixes the content width it measures against
    await render(<div style={{ width: 358 }}>{chart}</div>);
    const svg = page.getByRole('img', { name: '図' }).element();
    if (!(svg instanceof SVGSVGElement)) throw new Error('not an <svg>');
    const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    const sizes = [...svg.querySelectorAll('text')].map((text) => Number.parseFloat(getComputedStyle(text).fontSize) * scale);
    expect(sizes.length).toBeGreaterThan(0);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(11);
  });
});
