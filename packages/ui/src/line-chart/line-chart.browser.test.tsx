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
    expect(svg.getAttribute('viewBox')).toBe('0 0 340 220');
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
    const svg = page.getByRole('img', { name: '勢い' }).element();
    expect(svg.innerHTML).not.toMatch(/NaN/);
    const [negative, positive] = [...svg.querySelectorAll('circle')].map((dot) => Number(dot.getAttribute('cy')));
    expect(negative).toBeGreaterThan(positive ?? Infinity);
  });

  it('renders tick text in the display zone and readable at phone width', async () => {
    await page.viewport(390, 800);
    await render(
      <div
        // oxlint-disable-next-line react/forbid-dom-props -- the test fixes the content width it measures against
        style={{ width: 358 }}
      >
        <LineChart
          title="勢い"
          timeZone="Asia/Tokyo"
          series={[
            {
              name: 'レス',
              points: [
                { t: T0, v: 1 },
                { t: T0 + 6 * HOUR, v: 4 },
              ],
            },
          ]}
        />
      </div>,
    );
    const svg = page.getByRole('img', { name: '勢い' }).element();
    const tick = [...svg.querySelectorAll('text')].find((text) => text.textContent === '12:00');
    expect(tick).toBeDefined();
    const scale = svg.getBoundingClientRect().width / 340;
    expect(Number.parseFloat(getComputedStyle(tick ?? svg).fontSize) * scale).toBeGreaterThanOrEqual(11);
  });

  it('keeps text at most 16px when the chart has room', async () => {
    await page.viewport(1280, 800);
    await render(
      <div
        // oxlint-disable-next-line react/forbid-dom-props -- the test fixes the content width it measures against
        style={{ width: 720 }}
      >
        <LineChart title="勢い" timeZone="Asia/Tokyo" series={[{ name: 'レス', points: [{ t: T0, v: 1 }] }]} />
      </div>,
    );
    const svg = page.getByRole('img', { name: '勢い' }).element();
    expect(Number.parseFloat(getComputedStyle(svg.querySelector('text') ?? svg).fontSize) * (svg.getBoundingClientRect().width / 340)).toBeLessThanOrEqual(16);
  });

  it('puts the values in a table with times in the display zone', async () => {
    await renderChart([{ t: T0, v: 1 }]);
    await page.getByText('値を表で見る').click();
    await expect.element(page.getByRole('cell', { name: '2026-12-20 09:00' })).toBeVisible();
  });
});
