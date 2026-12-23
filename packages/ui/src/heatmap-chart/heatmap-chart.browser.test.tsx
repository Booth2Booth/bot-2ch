import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { HeatmapChart } from './index';
import { textsOutside } from '../_test/svg-overflow';
import { tokenColor } from '../_test/token-color';
import '../_test/styles.css';

const hours = Array.from({ length: 24 }, (_, i) => String(i));

describe('HeatmapChart', () => {
  it('writes the values in wide cells, on the shade of their level', async () => {
    await render(<HeatmapChart title="時間帯" unit="件" columns={['朝', '夜']} rows={[{ label: '平日', values: [4, 42] }]} />);
    const cell = (value: string) => page.getByText(value, { exact: true }).first().element().parentElement?.querySelector('rect') ?? document.body;
    expect(getComputedStyle(cell('4')).fill).toBe(tokenColor('--colors-chart-heat-1'));
    expect(getComputedStyle(cell('42')).fill).toBe(tokenColor('--colors-chart-heat-5'));
  });

  it('outlines a cell without data and marks it with a dash', async () => {
    await render(<HeatmapChart title="時間帯" columns={['朝', '夜']} rows={[{ label: '平日', values: [4, null] }]} />);
    const empty = page.getByText('—', { exact: true }).first().element().parentElement?.querySelector('rect');
    expect(empty?.hasAttribute('data-level')).toBe(false);
  });

  it('keeps a day of 24 hours inside the viewBox without labels that touch', async () => {
    await render(<HeatmapChart title="時間帯" unit="件" columns={hours} rows={[{ label: 'とても長い行の見出しです', values: hours.map(Number) }]} />);
    const svg = page.getByRole('img', { name: '時間帯' }).element();
    expect(textsOutside(svg)).toEqual([]);
    const header = [...svg.querySelectorAll('text')].filter((text) => hours.includes(text.textContent ?? '')).map((text) => text.getBBox());
    const overlaps = header.slice(1).filter((box, index) => box.x < (header[index]?.x ?? 0) + (header[index]?.width ?? 0));
    expect(header.length).toBeGreaterThan(5);
    expect(overlaps).toEqual([]);
  });

  it('gives every value in the table, also when the cells are too small for them', async () => {
    await render(<HeatmapChart title="時間帯" columns={hours} rows={[{ label: '平日', values: hours.map((hour) => Number(hour) * 100) }]} />);
    await page.getByText('値を表で見る').click();
    await expect.element(page.getByRole('cell', { name: '2300' })).toBeInTheDocument();
  });
});
