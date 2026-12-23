import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { ScatterChart } from './index';
import { textsOutside } from '../_test/svg-overflow';
import '../_test/styles.css';

describe('ScatterChart', () => {
  it('draws each series in its own shape, the same as in the legend', async () => {
    await render(
      <ScatterChart
        title="点"
        x={{ label: '気温', unit: '℃' }}
        y={{ label: '売上' }}
        series={[
          { name: 'a', points: [{ x: 1, y: 1 }] },
          { name: 'b', points: [{ x: 2, y: 2 }] },
        ]}
      />,
    );
    const shapes = [...page.getByRole('img', { name: '点' }).element().querySelectorAll('path')].map((path) => path.getAttribute('d'));
    const legend = page
      .getByRole('listitem')
      .elements()
      .map((item) => item.querySelector('path')?.getAttribute('d'));
    expect(new Set(shapes).size).toBe(2);
    expect(legend).toEqual(shapes);
    await expect.element(page.getByText('気温 (℃) →')).toBeVisible();
    await expect.element(page.getByText('↑ 売上')).toBeVisible();
  });

  it('keeps long axis names and large ticks inside the viewBox', async () => {
    const label = 'とても長い軸の名前'.repeat(4);
    await render(
      <ScatterChart
        title="点"
        x={{ label, unit: '単位' }}
        y={{ label, unit: '単位' }}
        series={[
          {
            name: 'a',
            points: [
              { x: -123_456_789, y: -5e12 },
              { x: 987_654_321, y: 4e12 },
            ],
          },
        ]}
      />,
    );
    expect(textsOutside(page.getByRole('img', { name: '点' }).element())).toEqual([]);
  });
});
