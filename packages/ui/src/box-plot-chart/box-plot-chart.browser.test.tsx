import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { BoxPlotChart } from './index';
import type { Box } from './scale';
import { rowPlot } from '../_chart-svg/row-plot';
import { overlappingTexts, textsOutside } from '../_test/svg-overflow';
import { tokenColor } from '../_test/token-color';
import '../_test/styles.css';

const box = (values: Partial<Box> = {}): Box => ({ label: 'a', min: 0, q1: 2, median: 5, q3: 8, max: 10, ...values });

const draw = async (boxes: readonly Box[], unit?: string): Promise<Element> => {
  await render(<BoxPlotChart title="箱" unit={unit} boxes={boxes} />);
  return page.getByRole('img', { name: '箱' }).element();
};

/** Shapes of `svg`, strokes included, that reach outside its viewBox. */
const shapesOutside = (svg: Element): readonly string[] => {
  if (!(svg instanceof SVGSVGElement)) throw new Error('not an <svg>');
  const { width, height } = svg.viewBox.baseVal;
  return [...svg.querySelectorAll<SVGGraphicsElement>('line, rect, circle')].flatMap((shape) => {
    const { x, y, width: w, height: h } = shape.getBBox();
    const half = Number.parseFloat(getComputedStyle(shape).strokeWidth) / 2;
    const inside = x - half >= 0 && y - half >= 0 && x + w + half <= width && y + h + half <= height;
    return inside ? [] : [shape.outerHTML];
  });
};

const numberOf = (element: Element | null | undefined, name: string): number => Number(element?.getAttribute(name));

describe('BoxPlotChart', () => {
  it('draws a box from q1 to q3, whiskers with caps out to min and max, and hollow outliers', async () => {
    const svg = await draw([box({ outliers: [20] })]);
    const rect = svg.querySelector('rect');
    expect(rect?.getAttribute('height')).toBe('16');
    expect(rect?.getAttribute('fill')).toBe('var(--colors-chart-series-1)');
    const whiskers = [...svg.querySelectorAll('[data-part="whisker"]')];
    expect(whiskers.map((line) => [numberOf(line, 'x1'), numberOf(line, 'x2')])).toEqual([
      [numberOf(whiskers[0], 'x1'), numberOf(rect, 'x')],
      [numberOf(rect, 'x') + numberOf(rect, 'width'), numberOf(whiskers[1], 'x2')],
    ]);
    const caps = [...svg.querySelectorAll('[data-part="cap"]')];
    expect(caps.map((line) => numberOf(line, 'x1'))).toEqual([numberOf(whiskers[0], 'x1'), numberOf(whiskers[1], 'x2')]);
    expect(caps.every((line) => line.getAttribute('x1') === line.getAttribute('x2'))).toBe(true);
    const circle = svg.querySelector('circle');
    expect([circle?.getAttribute('r'), circle?.getAttribute('fill'), circle?.getAttribute('stroke'), circle?.getAttribute('stroke-width')]).toEqual([
      '3',
      'none',
      'var(--colors-chart-series-1)',
      '1.5',
    ]);
  });

  it.each([
    ['a wide box', box()],
    ['a box of no width', box({ min: 5, q1: 5, q3: 5, max: 5 })],
  ])('marks the median of %s with a dark core for the fill and a light rim for the background, past the box', async (_name, one) => {
    const svg = await draw([one]);
    const rim = svg.querySelector('[data-part="median-rim"]');
    const core = svg.querySelector('[data-part="median"]');
    if (rim === null || core === null) throw new Error('no median');
    expect(numberOf(rim, 'y2') - numberOf(rim, 'y1')).toBe(20);
    expect(numberOf(core, 'y2') - numberOf(core, 'y1')).toBe(16);
    expect(getComputedStyle(rim).stroke).toBe(tokenColor('--colors-text-primary'));
    expect(getComputedStyle(core).stroke).toBe(tokenColor('--colors-text-on-accent'));
    expect(Number.parseFloat(getComputedStyle(rim).strokeWidth)).toBeGreaterThan(Number.parseFloat(getComputedStyle(core).strokeWidth));
    expect(rim.compareDocumentPosition(core) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(svg.innerHTML).not.toMatch(/NaN/);
  });

  it('puts the median line at the median, and every outlier at its own value', async () => {
    const svg = await draw([box({ min: 10, q1: 20, median: 30, q3: 80, max: 90, outliers: [0, 100, 120] })]);
    const { at } = rowPlot({ labels: ['a'], values: [10, 90, 0, 100, 120] }).axis;
    for (const part of ['median-rim', 'median']) {
      const line = svg.querySelector(`[data-part="${part}"]`);
      expect([numberOf(line, 'x1'), numberOf(line, 'x2')]).toEqual([at(30), at(30)]);
    }
    expect([...svg.querySelectorAll('circle')].map((circle) => numberOf(circle, 'cx'))).toEqual([at(0), at(100), at(120)]);
  });

  it.each([
    ['below zero', box({ min: -80_000, q1: -60_000, median: -40_000, q3: -20_000, max: 0 })],
    ['above zero', box({ min: 0, q1: 100_000, median: 200_000, q3: 300_000, max: 500_000 })],
  ])('keeps seven character tick labels %s apart and inside the viewBox', async (_name, one) => {
    const svg = await draw([one]);
    expect([...svg.querySelectorAll('g > text')].map((text) => text.textContent?.length)).toContain(7);
    expect(textsOutside(svg)).toEqual([]);
    expect(overlappingTexts(svg)).toEqual([]);
  });

  it('has no legend, and lists the numbers in the table', async () => {
    await draw([box({ outliers: [20] })], '行');
    expect(page.getByRole('list', { name: '凡例' }).elements()).toEqual([]);
    await page.getByText('値を表で見る').click();
    await expect.element(page.getByRole('columnheader', { name: '中央値 (行)' })).toBeVisible();
    await expect.element(page.getByRole('cell', { name: '20' })).toBeVisible();
  });

  it('keeps the whole of a cut name in its title and in the table', async () => {
    const long = 'あ'.repeat(40);
    const svg = await draw([box({ label: long })]);
    expect(svg.querySelector('title')?.textContent).toBe(long);
    await page.getByText('値を表で見る').click();
    await expect.element(page.getByRole('cell', { name: long, exact: true })).toBeVisible();
  });

  it.each<[string, readonly Box[]]>([
    ['40 character names', [box({ label: 'あ'.repeat(40) }), box({ label: 'M'.repeat(40) })]],
    ['an outlier far below and above', [box({ outliers: [-1_000_000, 1_000_000] })]],
    ['outliers at the widest range', [box({ outliers: [-1.7e308, 1.7e308] })]],
    ['the smallest doubles', [box({ min: 1e-310, q1: 1e-310, median: 1e-310, q3: 2e-310, max: 2e-310 })]],
    ['Unix ms', [box({ min: 1_766_493_000_000, q1: 1_766_493_000_000, median: 1_766_493_100_000, q3: 1_766_493_200_000, max: 1_766_493_300_000 })]],
    ['one value', [box({ min: 5, q1: 5, median: 5, q3: 5, max: 5 })]],
    ['50 rows', Array.from({ length: 50 }, (_, index) => box({ label: `項目 ${index}` }))],
  ])('keeps the texts of %s apart, and everything inside the viewBox', async (_name, boxes) => {
    const svg = await draw(boxes, 'とても長い単位の名前');
    expect(textsOutside(svg)).toEqual([]);
    expect(overlappingTexts(svg)).toEqual([]);
    expect(shapesOutside(svg)).toEqual([]);
    expect(svg.querySelectorAll('rect').length).toBe(boxes.length);
    expect(svg.innerHTML).not.toMatch(/NaN/);
  });
});
