import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { TimelineChart } from './index';
import '../_test/styles.css';

const T0 = Date.UTC(2026, 11, 20, 0, 0, 0);
const HOUR = 3_600_000;

const viewBoxWidth = (svg: Element): number => (svg instanceof SVGSVGElement ? svg.viewBox.baseVal.width : 0);

describe('TimelineChart', () => {
  it('is an image named by its title that scales by viewBox', async () => {
    await render(<TimelineChart title="稼働" timeZone="Asia/Tokyo" lanes={[{ name: 'bot', spans: [{ start: T0, end: T0 + HOUR }] }]} />);
    const svg = page.getByRole('img', { name: '稼働' }).element();
    expect(svg.getAttribute('viewBox')).toMatch(/^0 0 340 \d+$/);
    expect(svg.hasAttribute('width')).toBe(false);
  });

  it('draws a single span, even an instant, with finite geometry', async () => {
    await render(<TimelineChart title="稼働" timeZone="Asia/Tokyo" lanes={[{ name: 'bot', spans: [{ start: T0, end: T0 }] }]} />);
    const svg = page.getByRole('img', { name: '稼働' }).element();
    expect(svg.querySelectorAll('rect')).toHaveLength(1);
    expect(svg.innerHTML).not.toMatch(/NaN/);
  });

  it('places a later span to the right of an earlier one', async () => {
    await render(
      <TimelineChart
        title="稼働"
        timeZone="Asia/Tokyo"
        lanes={[
          {
            name: 'bot',
            spans: [
              { start: T0, end: T0 + HOUR },
              { start: T0 + 2 * HOUR, end: T0 + 5 * HOUR },
            ],
          },
        ]}
      />,
    );
    const [first, second] = [...page.getByRole('img', { name: '稼働' }).element().querySelectorAll('rect')].map((rect) => ({
      x: Number(rect.getAttribute('x')),
      width: Number(rect.getAttribute('width')),
    }));
    expect((first?.x ?? 0) + (first?.width ?? 0)).toBeLessThan(second?.x ?? 0);
    expect(second?.width).toBeGreaterThan(first?.width ?? 0);
  });

  it('lists lane, start and end in the table', async () => {
    await render(<TimelineChart title="稼働" timeZone="Asia/Tokyo" lanes={[{ name: 'bot', spans: [{ start: T0, end: T0 + HOUR, label: '巡回' }] }]} />);
    await page.getByText('値を表で見る').click();
    await expect.element(page.getByRole('cell', { name: '2026-12-20 10:00' })).toBeVisible();
  });

  it('renders text at least 11px at phone width', async () => {
    await page.viewport(390, 800);
    await render(
      <div
        // oxlint-disable-next-line react/forbid-dom-props -- the test fixes the content width it measures against
        style={{ width: 358 }}
      >
        <TimelineChart title="稼働" timeZone="Asia/Tokyo" lanes={[{ name: 'bot', spans: [{ start: T0, end: T0 + 6 * HOUR }] }]} />
      </div>,
    );
    const svg = page.getByRole('img', { name: '稼働' }).element();
    const text = svg.querySelector('text');
    const scale = svg.getBoundingClientRect().width / viewBoxWidth(svg);
    expect(Number.parseFloat(getComputedStyle(text ?? svg).fontSize) * scale).toBeGreaterThanOrEqual(11);
  });

  it.each([
    ['six hours', 6 * HOUR],
    ['three days', 3 * 24 * HOUR],
  ])('keeps every tick label inside the svg over %s at phone width', async (_name, span) => {
    await page.viewport(390, 800);
    await render(
      <div
        // oxlint-disable-next-line react/forbid-dom-props -- the test fixes the content width it measures against
        style={{ width: 358 }}
      >
        <TimelineChart title="稼働" timeZone="Asia/Tokyo" lanes={[{ name: 'とても長いレーンの名前', spans: [{ start: T0, end: T0 + span }] }]} />
      </div>,
    );
    const svg = page.getByRole('img', { name: '稼働' }).element();
    const box = svg.getBoundingClientRect();
    const texts = [...svg.querySelectorAll('text')];
    expect(texts.filter((text) => /\d\d:\d\d$/.test(text.textContent ?? '')).length).toBeGreaterThan(1);
    for (const text of texts) {
      const rect = text.getBoundingClientRect();
      expect(rect.left).toBeGreaterThanOrEqual(box.left - 0.5);
      expect(rect.right).toBeLessThanOrEqual(box.right + 0.5);
    }
  });
  it('turns the time labels when asked and keeps them inside the svg at phone width', async () => {
    await page.viewport(390, 800);
    await render(
      <div
        // oxlint-disable-next-line react/forbid-dom-props -- the test fixes the content width it measures against
        style={{ width: 358 }}
      >
        <TimelineChart title="在宅" timeZone="Asia/Tokyo" xLabelAngle={45} lanes={[{ name: '父', spans: [{ start: Date.UTC(2026, 11, 17, 15), end: Date.UTC(2026, 11, 17, 15) + 3 * 86_400_000 }] }]} />
      </div>,
    );
    const svg = page.getByRole('img', { name: '在宅' }).element();
    const box = svg.getBoundingClientRect();
    const ticks = [...svg.querySelectorAll('text')].filter((text) => /\d\d:\d\d$/.test(text.textContent ?? ''));
    expect(ticks.length).toBeGreaterThan(1);
    for (const tick of ticks) {
      expect(tick.getAttribute('transform')).toMatch(/^rotate\(-45 /);
      const rect = tick.getBoundingClientRect();
      expect(rect.left).toBeGreaterThanOrEqual(box.left - 0.5);
      expect(rect.right).toBeLessThanOrEqual(box.right + 0.5);
      expect(rect.bottom).toBeLessThanOrEqual(box.bottom + 0.5);
    }
    const scale = box.width / (svg instanceof SVGSVGElement ? svg.viewBox.baseVal.width : 1);
    expect(Number.parseFloat(getComputedStyle(ticks[0] ?? svg).fontSize) * scale).toBeGreaterThanOrEqual(11);
  });
});
