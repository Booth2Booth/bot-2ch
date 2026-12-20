import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { LineChart } from './index';
import '../_test/styles.css';

const T0 = Date.UTC(2026, 11, 20, 0, 0, 0);
const HOUR = 3_600_000;

const renderChart = (points: readonly { t: number; v: number }[]) => render(<LineChart title="勢い" unit="件" timeZone="Asia/Tokyo" series={[{ name: 'レス', points }]} />);

describe('LineChart', () => {
  it('is an image named by its title that scales by viewBox', async () => {
    await renderChart([
      { t: T0, v: 1 },
      { t: T0 + HOUR, v: 4 },
    ]);
    const svg = page.getByRole('img', { name: '勢い' }).element();
    expect(svg.getAttribute('viewBox')).toBe('0 0 640 240');
    expect(svg.hasAttribute('width')).toBe(false);
    expect(getComputedStyle(svg).width).not.toBe('0px');
  });

  it('draws a single point as a dot with finite path data', async () => {
    await renderChart([{ t: T0, v: 5 }]);
    const svg = page.getByRole('img', { name: '勢い' }).element();
    expect(svg.querySelectorAll('circle')).toHaveLength(1);
    expect(svg.innerHTML).not.toMatch(/NaN/);
  });

  it('draws negative values', async () => {
    await renderChart([
      { t: T0, v: -3 },
      { t: T0 + HOUR, v: 2 },
    ]);
    expect(page.getByRole('img', { name: '勢い' }).element().innerHTML).not.toMatch(/NaN/);
  });

  it('puts the values in a table with times in the display zone', async () => {
    await renderChart([{ t: T0, v: 1 }]);
    await page.getByText('値を表で見る').click();
    await expect.element(page.getByRole('cell', { name: '2026-12-20 09:00' })).toBeVisible();
  });
});
