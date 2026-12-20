import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { BarChart } from './index';
import '../_test/styles.css';

const renderChart = (bars: readonly { label: string; value: number }[]) => render(<BarChart title="板別" unit="件" bars={bars} />);

const viewBoxWidth = (svg: Element): number => (svg instanceof SVGSVGElement ? svg.viewBox.baseVal.width : 0);

describe('BarChart', () => {
  it('is an image named by its title that scales by viewBox', async () => {
    await renderChart([{ label: 'a', value: 3 }]);
    const svg = page.getByRole('img', { name: '板別' }).element();
    expect(svg.getAttribute('viewBox')).toMatch(/^0 0 340 \d+$/);
    expect(svg.hasAttribute('width')).toBe(false);
  });

  it('draws a zero value as an empty bar and a negative value left of the zero line', async () => {
    await renderChart([
      { label: 'zero', value: 0 },
      { label: 'neg', value: -4 },
      { label: 'pos', value: 4 },
    ]);
    const svg = page.getByRole('img', { name: '板別' }).element();
    const [zero, neg, pos] = [...svg.querySelectorAll('rect')];
    expect(zero?.getAttribute('width')).toBe('0');
    const zeroX = Number(svg.querySelector('line')?.getAttribute('x1'));
    expect(Number(pos?.getAttribute('x'))).toBe(zeroX);
    expect(Number(neg?.getAttribute('x'))).toBeLessThan(zeroX);
    expect(svg.innerHTML).not.toMatch(/NaN/);
  });

  it('shows the start of a long label and ends it with an ellipsis', async () => {
    const full = 'これはとても長い日本語のラベルでありスペースに収まらない文字列です';
    await renderChart([{ label: full, value: 3 }]);
    const svg = page.getByRole('img', { name: '板別' }).element();
    const label = [...svg.querySelectorAll('text')].find((text) => text.textContent?.startsWith('これは'));
    expect(label?.textContent?.endsWith('…')).toBe(true);
    expect(svg.querySelector('title')?.textContent).toBe(full);
  });

  it('lists label and value in the table', async () => {
    await renderChart([{ label: 'a', value: 3 }]);
    await page.getByText('値を表で見る').click();
    await expect.element(page.getByRole('cell', { name: 'a' }).first()).toBeVisible();
  });

  it('renders text at least 11px at phone width', async () => {
    await page.viewport(390, 800);
    await render(
      <div
        // oxlint-disable-next-line react/forbid-dom-props -- the test fixes the content width it measures against
        style={{ width: 358 }}
      >
        <BarChart title="板別" unit="件" bars={[{ label: 'a', value: 3 }]} />
      </div>,
    );
    const svg = page.getByRole('img', { name: '板別' }).element();
    const text = svg.querySelector('text');
    const scale = svg.getBoundingClientRect().width / viewBoxWidth(svg);
    expect(Number.parseFloat(getComputedStyle(text ?? svg).fontSize) * scale).toBeGreaterThanOrEqual(11);
  });
});
