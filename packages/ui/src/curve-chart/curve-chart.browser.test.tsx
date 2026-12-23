import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { CurveChart } from './index';
import { curveModel } from './scale';
import { overlappingTexts, textsOutside } from '../_test/svg-overflow';
import '../_test/styles.css';

const svgOf = () => page.getByRole('img', { name: '曲線' }).element();
const all = (selector: string) => [...svgOf().querySelectorAll(selector)];

const banded = (name: string, offset: number) => ({
  name,
  points: [
    { x: 0, y: 1 + offset, low: offset, high: 2 + offset },
    { x: 1, y: 2 + offset, low: 1 + offset, high: 3 + offset },
  ],
});

describe('CurveChart', () => {
  it('draws every band, then every line, then every marker', async () => {
    await render(<CurveChart title="曲線" x={{ label: 'x' }} y={{ label: 'y' }} series={[banded('a', 0), banded('b', 1)]} />);
    const layers = all('path').map((path) => path.closest('[data-layer]')?.getAttribute('data-layer'));
    expect(layers).toEqual(['band', 'band', 'line', 'line', 'marker', 'marker', 'marker', 'marker']);
    const [band] = all('[data-layer="band"] path');
    expect(band?.getAttribute('fill')).toBe('var(--colors-chart-series-1)');
    expect(band?.getAttribute('fill-opacity')).toBe('0.2');
    const [, line] = all('[data-layer="line"] path');
    expect(line?.getAttribute('fill')).toBe('none');
    expect(line?.getAttribute('stroke')).toBe('var(--colors-chart-series-2)');
    expect(line?.getAttribute('stroke-width')).toBe('2');
  });

  it('draws the markers of each series in the same shape as the legend', async () => {
    await render(<CurveChart title="曲線" x={{ label: '件数', unit: '件' }} y={{ label: '正解率' }} series={[banded('a', 0), banded('b', 1)]} />);
    const shapes = all('[data-layer="marker"] g').map((group) => group.querySelector('path')?.getAttribute('d'));
    const legend = page
      .getByRole('listitem')
      .elements()
      .map((item) => item.querySelector('path')?.getAttribute('d'));
    expect(new Set(shapes).size).toBe(2);
    expect(legend).toEqual(shapes);
    await expect.element(page.getByText('件数 (件) →')).toBeVisible();
    await expect.element(page.getByText('↑ 正解率')).toBeVisible();
  });

  it('keeps the band of a single point visible, under its marker', async () => {
    await render(<CurveChart title="曲線" x={{ label: 'x' }} y={{ label: 'y' }} series={[{ name: 'a', points: [{ x: 1, y: 5, low: 1, high: 9 }] }]} />);
    const [stem] = all('[data-layer="band"] path');
    expect(stem?.getAttribute('stroke')).toBe('var(--colors-chart-series-1)');
    expect(stem?.getAttribute('stroke-width')).toBe('2');
    expect(stem instanceof SVGGraphicsElement ? stem.getBBox().height : 0).toBeGreaterThan(20);
    expect(all('[data-layer="marker"] path')).toHaveLength(1);
  });

  it('draws no band path for a series without one', async () => {
    await render(<CurveChart title="曲線" x={{ label: 'x' }} y={{ label: 'y' }} series={[{ name: 'a', points: [{ x: 1, y: 1 }] }, banded('b', 0)]} />);
    expect(all('[data-layer="band"] path')).toHaveLength(1);
  });

  it('puts the markers of each series on its points, in its colour', async () => {
    const series = [banded('a', 0), banded('b', 1)];
    await render(<CurveChart title="曲線" x={{ label: 'x' }} y={{ label: 'y' }} series={series} />);
    const drawn = all('[data-layer="marker"] path').map((path) => [path.getAttribute('transform'), path.closest('[fill]')?.getAttribute('fill')]);
    const expected = curveModel({ series }).series.flatMap(({ dots }, index) => dots.map((dot) => [`translate(${dot.x} ${dot.y})`, `var(--colors-chart-series-${index + 1})`]));
    expect(drawn).toEqual(expected);
  });

  it.each([
    ['band', 'fill', banded('b', 0)],
    ['one-point stem', 'stroke', { name: 'b', points: [{ x: 1, y: 5, low: 1, high: 9 }] }],
  ])('colours the %s by its series, not by its place among the bands', async (_name, attribute, second) => {
    await render(<CurveChart title="曲線" x={{ label: 'x' }} y={{ label: 'y' }} series={[{ name: 'a', points: [{ x: 0, y: 0 }] }, second]} />);
    const [band] = all('[data-layer="band"] path');
    expect(band?.getAttribute(attribute)).toBe('var(--colors-chart-series-2)');
  });

  it('shows the bounds in the table of values', async () => {
    const { container } = await render(<CurveChart title="曲線" x={{ label: 'x' }} y={{ label: 'y' }} series={[banded('a', 10)]} />);
    const textsOf = (selector: string) => [...container.querySelectorAll(selector)].map((cell) => cell.textContent);
    expect(textsOf('table th')).toEqual(['系列', 'x', 'y', '下限', '上限']);
    expect(textsOf('table tbody tr:first-child td')).toEqual(['a', '0', '11', '10', '12']);
  });

  it.each([
    ['0 to 120,000', 0, 120_000],
    ['-50,000 to 50,000', -50_000, 100_000],
    ['Unix ms over 5 minutes', 1_766_493_000_000, 300_000],
    ['negative Unix ms over 5 minutes', -1_766_493_000_000, 300_000],
    ['the widest labels', -888_888_888, 1_777_777_776],
    ['one large value', 1_766_493_000_000, 0],
    ['the smallest doubles', 1e-310, 1e-310],
  ])('keeps the texts of %s apart and inside the viewBox', async (_name, low, span) => {
    const name = 'とても長い軸の名前'.repeat(5).slice(0, 40);
    const points = [
      { x: low, y: low, low, high: low + span },
      { x: low + span, y: low + span, low, high: low + span },
    ];
    await render(<CurveChart title="曲線" x={{ label: name }} y={{ label: name }} series={[{ name: 'a', points }]} />);
    expect(textsOutside(svgOf())).toEqual([]);
    expect(overlappingTexts(svgOf())).toEqual([]);
    expect(all('line').length).toBeGreaterThan(4);
  });
});
