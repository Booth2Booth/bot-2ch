import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { PieChart } from './index';
import '../_test/styles.css';

const slices = [
  { label: '雑談', value: 60 },
  { label: 'ニュース', value: 38 },
  { label: '開発', value: 2 },
];

describe('PieChart', () => {
  it('matches each slice to its legend entry by number, with its share in words', async () => {
    await render(<PieChart title="割合" unit="件" slices={slices} />);
    const svg = page.getByRole('img', { name: '割合' }).element();
    expect([...svg.querySelectorAll('text')].map((text) => text.textContent)).toEqual(['1', '2']);
    expect(
      page
        .getByRole('listitem')
        .elements()
        .map((item) => item.textContent),
    ).toEqual(['1 雑談 60%', '2 ニュース 38%', '3 開発 2%']);
  });

  it('lists the values in the table', async () => {
    await render(<PieChart title="割合" unit="件" slices={slices} />);
    await page.getByText('値を表で見る').click();
    await expect.element(page.getByRole('row').filter({ hasText: '雑談' })).toHaveTextContent('雑談6060%');
  });
});
