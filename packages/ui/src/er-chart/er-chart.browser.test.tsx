import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { ERChart, type ERChartProps } from './index';
import { overlappingTexts, textsOutside } from '../_test/svg-overflow';
import '../_test/styles.css';

const BOARD: ERChartProps = {
  title: '板',
  entities: [
    {
      id: 'threads',
      label: 'threads',
      columns: [
        { name: 'id', type: 'text', key: 'primary' },
        { name: 'title', type: 'text' },
      ],
    },
    {
      id: 'posts',
      label: 'posts',
      columns: [
        { name: 'id', type: 'text', key: 'primary' },
        { name: 'thread_id', type: 'text', key: 'foreign' },
      ],
    },
  ],
  relations: [{ from: 'threads', to: 'posts', fromCount: 'one', toCount: 'zeroOrMore', label: '持つ' }],
};

/** 40 characters that end in `index`, so that no two are the same. */
const longName = (filler: string, index: number): string => `${filler.repeat(40 - String(index).length)}${index}`;

const COUNTS = ['one', 'zeroOrOne', 'oneOrMore', 'zeroOrMore'] as const;

/** Every limit at once: tables joined in a tangle, one of them to itself, and three times to the same other. */
const fullOf = (filler: string, direction: 'down' | 'right'): ERChartProps => ({
  title: '上限',
  direction,
  entities: Array.from({ length: 20 }, (_, table) => ({
    id: `t${table}`,
    label: longName(filler, table),
    columns: Array.from({ length: 20 }, (__, column) => ({ name: longName(filler, column), type: longName(filler, column), key: 'both' })),
  })),
  relations: Array.from({ length: 30 }, (_, index) => ({
    from: `t${index < 3 ? 0 : index % 20}`,
    to: `t${index < 3 ? 1 : (index * 7) % 20}`,
    fromCount: COUNTS[index % 4] ?? 'one',
    toCount: 'zeroOrMore',
    label: longName(filler, index),
  })),
});

const draw = async (props: ERChartProps): Promise<Element> => {
  await render(<ERChart {...props} />);
  return page.getByRole('img', { name: props.title }).element();
};

const tableGroups = (svg: Element) => [...svg.querySelectorAll('g')].filter((group) => group.querySelectorAll(':scope > rect').length === 3);

/** Texts that reach over the outline of the table they belong to. */
const textsOverTables = (svg: Element): readonly string[] =>
  tableGroups(svg).flatMap((group) => {
    const box = group.getBBox();
    const outline = group.querySelector('rect')?.getBBox() ?? new DOMRect();
    const isInside = box.x >= outline.x - 0.5 && box.y >= outline.y - 0.5 && box.x + box.width <= outline.x + outline.width + 0.5 && box.y + box.height <= outline.y + outline.height + 0.5;
    return isInside ? [] : [group.textContent ?? ''];
  });

describe('ERChart', () => {
  it('draws the columns of both tables, and the counts and the label between them', async () => {
    const svg = await draw(BOARD);
    const texts = [...svg.querySelectorAll('text')].map((text) => text.textContent);
    expect(texts.toSorted()).toEqual(['0..*', '1', 'FK', 'PK', 'PK', 'id', 'id', 'posts', 'text', 'text', 'text', 'text', 'thread_id', 'threads', 'title', '持つ']);
    expect([textsOutside(svg), overlappingTexts(svg), textsOverTables(svg)]).toEqual([[], [], []]);
  });

  it.each([
    ['あ', 'right'],
    ['あ', 'down'],
    ['W', 'right'],
    ['W', 'down'],
  ] as const)('keeps every text inside and apart at the limits: %s, %s', async (filler, direction) => {
    const svg = await draw(fullOf(filler, direction));
    expect(textsOutside(svg)).toEqual([]);
    expect(overlappingTexts(svg)).toEqual([]);
    expect(tableGroups(svg)).toHaveLength(20);
    expect(textsOverTables(svg)).toEqual([]);
  });

  it('gives the same content in the table under it', async () => {
    await draw(BOARD);
    await page.getByText('値を表で見る').click();
    await expect.element(page.getByRole('cell', { name: '1—0..* posts（持つ）' })).toBeVisible();
    await expect.element(page.getByRole('cell', { name: 'thread_id' })).toBeVisible();
  });

  it('has no accessibility violation (axe)', async () => {
    await draw(BOARD);
    const { violations } = await axe.run(document.body, { rules: { region: { enabled: false } } });
    expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ html }) => html).join(' ')}`)).toEqual([]);
  });
});
