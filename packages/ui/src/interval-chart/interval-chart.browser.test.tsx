import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { IntervalChart, type IntervalChartProps } from './index';
import { rowPlot } from '../_chart-svg/row-plot';
import { overlappingTexts, textsOutside } from '../_test/svg-overflow';
import { tokenColor } from '../_test/token-color';
import '../_test/styles.css';

type Input = Omit<IntervalChartProps, 'title'>;

const row = { label: 'a', value: 2, low: 1, high: 4 };

const draw = async (input: Input): Promise<Element> => {
  await render(<IntervalChart title="区間" {...input} />);
  return page.getByRole('img', { name: '区間' }).element();
};

/** Shapes of `svg`, strokes included, that reach outside its viewBox. */
const shapesOutside = (svg: Element): readonly string[] => {
  if (!(svg instanceof SVGSVGElement)) throw new Error('not an <svg>');
  const { width, height } = svg.viewBox.baseVal;
  return [...svg.querySelectorAll<SVGGraphicsElement>('line, rect')].flatMap((shape) => {
    const { x, y, width: w, height: h } = shape.getBBox();
    const half = Number.parseFloat(getComputedStyle(shape).strokeWidth) / 2 || 0;
    const inside = x - (w === 0 ? half : 0) >= 0 && y >= 0 && x + w + (w === 0 ? half : 0) <= width && y + h <= height;
    return inside ? [] : [shape.outerHTML];
  });
};

const numberOf = (element: Element | null | undefined, name: string): number => Number(element?.getAttribute(name));

describe('IntervalChart', () => {
  it('draws a line from low to high with a cap at each end, and an 8 by 8 square at the value', async () => {
    const svg = await draw({ rows: [row] });
    const span = svg.querySelector('[data-part="span"]');
    const caps = [...svg.querySelectorAll('[data-part="cap"]')];
    expect(caps.map((line) => numberOf(line, 'x1'))).toEqual([numberOf(span, 'x1'), numberOf(span, 'x2')]);
    const square = svg.querySelector('rect');
    expect([numberOf(square, 'width'), numberOf(square, 'height')]).toEqual([8, 8]);
    expect(square?.getAttribute('fill')).toBe('var(--colors-chart-series-1)');
    expect(numberOf(square, 'x') + 4).toBeGreaterThan(numberOf(span, 'x1'));
    expect(numberOf(square, 'x') + 4).toBeLessThan(numberOf(span, 'x2'));
    expect(numberOf(square, 'y') + 4).toBe(numberOf(span, 'y1'));
  });

  it('puts the square at the value and the reference at the reference, on an interval that is not even about either', async () => {
    const svg = await draw({ reference: 4.3, rows: [{ label: 'a', value: 2, low: 1, high: 10 }] });
    const { at } = rowPlot({ labels: ['a'], values: [1, 10, 4.3] }).axis;
    expect(numberOf(svg.querySelector('rect'), 'x') + 4).toBeCloseTo(at(2), 6);
    for (const part of ['reference-gap', 'reference']) {
      const line = svg.querySelector(`[data-part="${part}"]`);
      expect([numberOf(line, 'x1'), numberOf(line, 'x2')]).toEqual([at(4.3), at(4.3)]);
    }
  });

  it.each([
    ['below zero', { label: 'a', value: -40_000, low: -80_000, high: 0 }],
    ['above zero', { label: 'a', value: 200_000, low: 0, high: 500_000 }],
  ])('keeps seven character tick labels %s apart and inside the viewBox', async (_name, one) => {
    const svg = await draw({ rows: [one] });
    expect([...svg.querySelectorAll('g > text')].map((text) => text.textContent?.length)).toContain(7);
    expect(textsOutside(svg)).toEqual([]);
    expect(overlappingTexts(svg)).toEqual([]);
  });

  it('draws a dashed reference through every row, behind the intervals and apart from the grid line it sits on', async () => {
    const svg = await draw({
      reference: 1,
      rows: [
        { ...row, value: 1.6, low: 0.7, high: 2.3 },
        { ...row, label: 'b' },
      ],
    });
    const reference = svg.querySelector('[data-part="reference"]');
    const gap = svg.querySelector('[data-part="reference-gap"]');
    const grid = [...svg.querySelectorAll('line:not([data-part])')];
    if (reference === null || gap === null) throw new Error('no reference');
    expect(grid.map((line) => line.getAttribute('x1'))).toContain(reference.getAttribute('x1'));
    expect([reference.getAttribute('y1'), reference.getAttribute('y2')]).toEqual(['8', '64']);
    expect(getComputedStyle(reference).strokeDasharray).not.toBe('none');
    expect(reference.getAttribute('stroke')).toBe('var(--colors-chart-series-8)');
    expect(getComputedStyle(gap).stroke).toBe(tokenColor('--colors-bg-surface'));
    expect(Number.parseFloat(getComputedStyle(gap).strokeWidth)).toBeGreaterThanOrEqual(Number.parseFloat(getComputedStyle(reference).strokeWidth));
    expect(gap.compareDocumentPosition(reference) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const square = svg.querySelector('rect');
    expect(reference.compareDocumentPosition(square ?? svg) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await expect.element(page.getByRole('listitem')).toHaveTextContent('基準 1');
  });

  it('has neither a reference line nor a legend without a reference', async () => {
    const svg = await draw({ rows: [row] });
    expect(svg.querySelector('[data-part^="reference"]')).toBeNull();
    expect(page.getByRole('list', { name: '凡例' }).elements()).toEqual([]);
  });

  it('lists value, low and high in the table', async () => {
    await draw({ unit: '秒', rows: [row] });
    await page.getByText('値を表で見る').click();
    await expect.element(page.getByRole('columnheader', { name: '下限 (秒)' })).toBeVisible();
    await expect.element(page.getByRole('cell', { name: '4' })).toBeVisible();
  });

  it('keeps the whole of a cut name in its title and in the table', async () => {
    const long = 'あ'.repeat(40);
    const svg = await draw({ rows: [{ ...row, label: long }] });
    expect(svg.querySelector('title')?.textContent).toBe(long);
    await page.getByText('値を表で見る').click();
    await expect.element(page.getByRole('cell', { name: long, exact: true })).toBeVisible();
  });

  it.each<[string, Input]>([
    [
      '40 character names',
      {
        rows: [
          { ...row, label: 'あ'.repeat(40) },
          { ...row, label: 'M'.repeat(40) },
        ],
      },
    ],
    ['a reference far below', { reference: -1_000_000, rows: [row] }],
    ['a reference far above', { reference: 1.7e308, rows: [row] }],
    ['the smallest doubles', { rows: [{ label: 'a', value: 1e-310, low: 1e-310, high: 2e-310 }] }],
    ['Unix ms', { reference: 1_766_493_000_000, rows: [{ label: 'a', value: 1_766_493_100_000, low: 1_766_493_000_000, high: 1_766_493_300_000 }] }],
    ['one value', { rows: [{ label: 'a', value: 5, low: 5, high: 5 }] }],
    ['50 rows', { reference: 2, rows: Array.from({ length: 50 }, (_, index) => ({ ...row, label: `項目 ${index}` })) }],
  ])('keeps the texts of %s apart, and everything inside the viewBox', async (_name, input) => {
    const svg = await draw({ unit: 'とても長い単位の名前', ...input });
    expect(textsOutside(svg)).toEqual([]);
    expect(overlappingTexts(svg)).toEqual([]);
    expect(shapesOutside(svg)).toEqual([]);
    expect(svg.querySelectorAll('rect').length).toBe(input.rows.length);
    expect(svg.innerHTML).not.toMatch(/NaN/);
  });
});
