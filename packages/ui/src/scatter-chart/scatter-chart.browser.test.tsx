import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { ScatterChart } from './index';
import { overlappingTexts, textsOutside } from '../_test/svg-overflow';
import '../_test/styles.css';

describe('ScatterChart', () => {
  it('draws each series in its own shape, the same as in the legend', async () => {
    await render(
      <ScatterChart
        title="点"
        x={{ label: '気温', unit: '℃' }}
        y={{ label: '売上' }}
        series={[
          { name: 'a', points: [{ x: 1, y: 1 }] },
          { name: 'b', points: [{ x: 2, y: 2 }] },
        ]}
      />,
    );
    const shapes = [...page.getByRole('img', { name: '点' }).element().querySelectorAll('path')].map((path) => path.getAttribute('d'));
    const legend = page
      .getByRole('listitem')
      .elements()
      .map((item) => item.querySelector('path')?.getAttribute('d'));
    expect(new Set(shapes).size).toBe(2);
    expect(legend).toEqual(shapes);
    await expect.element(page.getByText('気温 (℃) →')).toBeVisible();
    await expect.element(page.getByText('↑ 売上')).toBeVisible();
  });

  it('keeps long axis names and large ticks inside the viewBox', async () => {
    const label = 'とても長い軸の名前'.repeat(4);
    await render(
      <ScatterChart
        title="点"
        x={{ label, unit: '単位' }}
        y={{ label, unit: '単位' }}
        series={[
          {
            name: 'a',
            points: [
              { x: -123_456_789, y: -5e12 },
              { x: 987_654_321, y: 4e12 },
            ],
          },
        ]}
      />,
    );
    expect(textsOutside(page.getByRole('img', { name: '点' }).element())).toEqual([]);
  });

  it.each([
    ['Unix ms over 5 minutes', 1_766_493_000_000, 300_000],
    ['negative Unix ms over 5 minutes', -1_766_493_000_000, 300_000],
    ['large values a fraction apart', 1e9, 0.01],
    ['the widest labels', -888_888_888, 1_777_777_776],
    ['one large value', 1_766_493_000_000, 0],
    ['the smallest doubles', 1e-310, 1e-310],
  ])('keeps the tick labels of %s apart and inside the viewBox', async (_name, low, span) => {
    const points = [
      { x: low, y: low },
      { x: low + span, y: low + span },
    ];
    await render(<ScatterChart title="点" x={{ label: 'あ'.repeat(40) }} y={{ label: '時刻', unit: 'ms' }} series={[{ name: 'a', points }]} />);
    const svg = page.getByRole('img', { name: '点' }).element();
    expect(textsOutside(svg)).toEqual([]);
    expect(overlappingTexts(svg)).toEqual([]);
    expect(svg.querySelectorAll('line').length).toBeGreaterThan(4);
  });

  it.each([
    [-50_000, 50_000],
    [-45_000, 45_000],
    [40_000, 160_000],
    [0, 120_000],
    [-9900, 2000],
    [-4.5e300, 4.5e300],
  ])('keeps the x tick labels of %d to %d apart and inside the viewBox', async (low, high) => {
    const points = [
      { x: low, y: 0 },
      { x: high, y: 1 },
    ];
    await render(<ScatterChart title="点" x={{ label: 'x' }} y={{ label: 'y' }} series={[{ name: 'a', points }]} />);
    const svg = page.getByRole('img', { name: '点' }).element();
    expect(textsOutside(svg)).toEqual([]);
    expect(overlappingTexts(svg)).toEqual([]);
  });

  it('starts the grid lines after the wider margin of long y labels', async () => {
    const points = [
      { x: 0, y: -10_100_000 },
      { x: 100, y: -10_000_000 },
    ];
    await render(<ScatterChart title="点" x={{ label: 'x' }} y={{ label: 'y' }} series={[{ name: 'a', points }]} />);
    const svg = page.getByRole('img', { name: '点' }).element();
    const across = [...svg.querySelectorAll('line')].filter((line) => line.getAttribute('y1') === line.getAttribute('y2'));
    expect(Number(across[0]?.getAttribute('x1'))).toBeCloseTo(65.97, 1);
    expect(textsOutside(svg)).toEqual([]);
    expect(overlappingTexts(svg)).toEqual([]);
  });

  it('ends the grid lines before the wider margin of a long last x label', async () => {
    const points = [
      { x: 0, y: 0 },
      { x: 400_000, y: 1 },
    ];
    await render(<ScatterChart title="点" x={{ label: 'x' }} y={{ label: 'y' }} series={[{ name: 'a', points }]} />);
    const svg = page.getByRole('img', { name: '点' }).element();
    const across = [...svg.querySelectorAll('line')].filter((line) => line.getAttribute('y1') === line.getAttribute('y2'));
    expect(Number(across[0]?.getAttribute('x2'))).toBeCloseTo(340 - 28.835, 3);
    expect(textsOutside(svg)).toEqual([]);
    expect(overlappingTexts(svg)).toEqual([]);
  });
});
