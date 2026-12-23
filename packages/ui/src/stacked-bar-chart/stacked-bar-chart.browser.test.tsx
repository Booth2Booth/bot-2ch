import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { StackedBarChart } from './index';
import { textsOutside } from '../_test/svg-overflow';
import '../_test/styles.css';

describe('StackedBarChart', () => {
  it('draws a segment per value over 0, with the values and the total written out', async () => {
    await render(
      <StackedBarChart
        title="投稿"
        unit="件"
        series={['bot', '人間']}
        bars={[
          { label: '雑談', values: [280, 132] },
          { label: '開発', values: [90, 0] },
        ]}
      />,
    );
    const svg = page.getByRole('img', { name: '投稿' }).element();
    expect(svg.querySelectorAll('rect')).toHaveLength(3);
    expect([...svg.querySelectorAll('text')].map((text) => text.lastChild?.textContent)).toEqual(['雑談', '280', '132', '412', '開発', '90', '90']);
    await expect.element(page.getByRole('listitem').filter({ hasText: '人間' })).toBeVisible();
  });

  it('keeps long labels and large totals inside the viewBox', async () => {
    await render(<StackedBarChart title="投稿" series={['a']} bars={[{ label: 'WWWWWWWWWWWWWWWWWWWW', values: [999_999] }]} />);
    expect(textsOutside(page.getByRole('img', { name: '投稿' }).element())).toEqual([]);
  });
});
