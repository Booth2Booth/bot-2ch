import type { UIElement, UISpec } from '@bot-2ch/domain/ui-spec/ui-spec';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../styles.css';
import { UIFence } from './index';

const WIDE_TABLE: UIElement = {
  type: 'Table',
  props: {
    title: '広い表',
    columns: Array.from({ length: 10 }, (_, i) => ({ label: `長い見出し ${i}` })),
    rows: [Array.from({ length: 10 }, () => '折り返さない長めの文章です')],
  },
};
const STAT: UIElement = { type: 'Stat', props: { label: '件数', value: 3 } };

const inside = (parent: UIElement): UISpec => ({ root: 'parent', elements: { parent, table: WIDE_TABLE, stat: STAT } });
const CHILDREN = ['table', 'stat'];

const PARENTS: readonly (readonly [string, UISpec])[] = [
  ['nothing', { root: 'table', elements: { table: WIDE_TABLE } }],
  ['a row Group', inside({ type: 'Group', props: { direction: 'row' }, children: CHILDREN })],
  ['a column Group', inside({ type: 'Group', props: { direction: 'column' }, children: CHILDREN })],
  ['a Disclosure', inside({ type: 'Disclosure', props: { summary: '詳細', open: true }, children: CHILDREN })],
  ['a Panel', inside({ type: 'Panel', props: { title: '枠' }, children: CHILDREN })],
  ['a Grid', inside({ type: 'Grid', props: { columns: 2 }, children: CHILDREN })],
  ['Tabs', inside({ type: 'Tabs', props: { labels: ['表', '数'] }, children: CHILDREN })],
];

beforeEach(async () => {
  await page.viewport(375, 800);
});
afterEach(async () => {
  await page.viewport(1280, 800);
});

describe('a wide Table on a phone', () => {
  it.each(PARENTS)('scrolls in its own box inside %s and never widens the page', async (_name, spec) => {
    await render(<UIFence spec={JSON.stringify(spec)} />);

    const box = page.getByRole('region', { name: '広い表' });
    await expect.element(box).toBeVisible();
    const { scrollWidth, clientWidth } = box.element();
    expect(scrollWidth).toBeGreaterThan(clientWidth);
    expect(clientWidth).toBeLessThanOrEqual(375);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
    for (const cell of box.element().querySelectorAll('td, th')) expect(getComputedStyle(cell).whiteSpace).toBe('nowrap');
  });
});
