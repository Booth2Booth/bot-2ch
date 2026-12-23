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

const around = (table: UIElement, parent: UIElement): UISpec => ({ root: 'parent', elements: { parent, table, stat: STAT } });
const inside = (parent: UIElement): UISpec => around(WIDE_TABLE, parent);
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

const PARENT_ELEMENTS = PARENTS.map(([name, { root, elements }]) => [name, elements[root]] as const);
const LONG_LABELS = [
  ['Japanese', '確認待ちの長い札'.repeat(5)],
  ['one Latin word', 'W'.repeat(40)],
] as const;
const LONG_BADGES = LONG_LABELS.flatMap(([script, label]) => PARENT_ELEMENTS.map(([name, parent]) => [script, name, label, parent] as const));

describe('a Badge on a phone', () => {
  it.each(LONG_BADGES)('shows a whole 40-character label (%s) inside %s and never widens the page', async (_script, _name, label, parent) => {
    const badge: UIElement = { type: 'Badge', props: { label } };
    const spec: UISpec = parent === undefined || parent.type === 'Table' ? { root: 'badge', elements: { badge } } : around(badge, parent);
    await render(<UIFence spec={JSON.stringify(spec)} />);

    const drawn = page.getByText(label, { exact: true });
    await expect.element(drawn).toBeVisible();
    const element = drawn.element();
    expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
    expect(element.getBoundingClientRect().right).toBeLessThanOrEqual(375);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
  });

  it('keeps a short label on one line beside others', async () => {
    const badge: UIElement = { type: 'Badge', props: { label: '確認 待ち' } };
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const spec: UISpec = { root: 'row', elements: { row: { type: 'Group', props: { direction: 'row' }, children: ids }, ...Object.fromEntries(ids.map((id) => [id, badge])) } };
    await render(<UIFence spec={JSON.stringify(spec)} />);

    const heights = page
      .getByText('確認 待ち')
      .elements()
      .map((element) => element.getBoundingClientRect().height);
    expect(heights).toHaveLength(8);
    expect(Math.max(...heights)).toBeLessThan(24);
  });
});
