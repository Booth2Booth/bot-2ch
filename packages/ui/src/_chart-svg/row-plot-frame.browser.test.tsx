import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { rowPlot } from './row-plot';
import { RowPlotFrame } from './row-plot-frame';
import { overlappingTexts, textsOutside } from '../_test/svg-overflow';
import '../_test/styles.css';

type Input = { readonly labels: readonly string[]; readonly values: readonly number[]; readonly unit?: string };

const draw = async ({ labels, values, unit }: Input): Promise<Element> => {
  await render(
    <RowPlotFrame title="行" unit={unit} model={rowPlot({ labels, values })}>
      <g />
    </RowPlotFrame>,
  );
  return page.getByRole('img', { name: '行' }).element();
};

const textsOf = (svg: Element): readonly (string | null)[] => [...svg.querySelectorAll('text')].map((text) => text.textContent);

describe('RowPlotFrame', () => {
  it('names each row and the value axis, with a grid line for each tick', async () => {
    const svg = await draw({ labels: ['甲', '乙'], values: [0, 10], unit: '行' });
    await expect.element(page.getByText('値 (行) →')).toBeVisible();
    expect(textsOf(svg)).toEqual(['甲甲', '乙乙', '0', '2', '4', '6', '8', '10', '値 (行) →']);
    expect(svg.querySelectorAll('line').length).toBe(svg.querySelectorAll('text').length - 3);
  });

  it('keeps the whole of a cut name in its title', async () => {
    const long = 'とても長い項目の名前'.repeat(4);
    const svg = await draw({ labels: [long], values: [1] });
    expect(svg.querySelector('title')?.textContent).toBe(long);
    expect(textsOf(svg)[0]).toBe(`${long}とても長い項…`);
  });

  it('says what the ticks of Unix ms values count from', async () => {
    await draw({ labels: ['a'], values: [1_766_493_000_000, 1_766_493_300_000], unit: 'ms' });
    await expect.element(page.getByText('値 (ms)・1766493000000 からの差 →')).toBeVisible();
  });

  it('names the value axis 値 alone without a unit', async () => {
    const svg = await draw({ labels: ['a'], values: [0, 10] });
    expect(textsOf(svg).at(-1)).toBe('値 →');
  });

  it('ends every row name at labelX', async () => {
    const labels = ['甲', 'a longer name'];
    const svg = await draw({ labels, values: [0, 10] });
    const { labelX } = rowPlot({ labels, values: [0, 10] }).layout;
    const names = [...svg.querySelectorAll('text')].slice(0, labels.length);
    for (const name of names) {
      const box = name.getBBox();
      expect(Math.abs(box.x + box.width - labelX)).toBeLessThanOrEqual(0.5);
    }
  });

  it('runs every grid line from the top to the baseline', async () => {
    const svg = await draw({ labels: ['a', 'b'], values: [0, 10] });
    const { top, baseline } = rowPlot({ labels: ['a', 'b'], values: [0, 10] }).layout;
    const lines = [...svg.querySelectorAll('line')];
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect([line.getAttribute('y1'), line.getAttribute('y2')]).toEqual([String(top), String(baseline)]);
    }
  });

  it.each([
    ['below zero', [-80_000, 0]],
    ['above zero', [0, 500_000]],
  ])('keeps seven character tick labels %s apart and inside the viewBox', async (_name, values) => {
    const svg = await draw({ labels: ['a'], values });
    expect([...svg.querySelectorAll('g > text')].map((text) => text.textContent?.length)).toContain(7);
    expect(textsOutside(svg)).toEqual([]);
    expect(overlappingTexts(svg)).toEqual([]);
  });

  it('draws its children over the grid', async () => {
    const svg = await draw({ labels: ['a'], values: [1] });
    expect(svg.lastElementChild?.tagName).toBe('g');
    expect(svg.lastElementChild?.childElementCount).toBe(0);
  });

  it.each([
    ['40 character Japanese names', ['あ'.repeat(40), '漢'.repeat(40)], [0, 1]],
    ['40 wide Latin letters', ['M'.repeat(40), 'W'.repeat(40)], [0, 1]],
    ['the widest tick labels', ['a'], [-888_888_888, 888_888_888]],
    ['six digit ticks', ['a'], [0, 888_888]],
    ['millions under zero', ['a'], [-999_900_000, -1_000_000]],
    ['tiny values', ['a'], [-0.000_05, 0.000_05]],
    ['the widest range', ['a'], [-1.7e308, 1.7e308]],
    ['wide exponent ticks', ['a'], [-8e300, -4e300]],
    ['wide exponent ticks around zero', ['a'], [-4.5e300, 4.5e300]],
    ['the smallest doubles', ['a'], [1e-310, 2e-310]],
    ['Unix ms over 5 minutes', ['a'], [1_766_493_000_000, 1_766_493_300_000]],
    ['negative Unix ms', ['a'], [-1_766_493_300_000, -1_766_493_000_000]],
    ['large values a fraction apart', ['a'], [1e9, 1e9 + 0.01]],
    ['one value', ['a'], [5]],
    ['one huge value', ['a'], [1.7e308]],
    ['50 rows', Array.from({ length: 50 }, (_, index) => `項目 ${index}`), [0, 100]],
  ])('keeps the texts of %s apart and inside the viewBox', async (_name, labels, values) => {
    const svg = await draw({ labels, values, unit: 'とても長い単位の名前'.repeat(4) });
    expect(textsOutside(svg)).toEqual([]);
    expect(overlappingTexts(svg)).toEqual([]);
  });
});
