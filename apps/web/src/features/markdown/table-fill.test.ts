import type { AlignType, Root, Table } from 'mdast';
import { describe, expect, it } from 'vitest';
import { MAX_FILLED_CELLS, remarkTableFillCap } from './table-fill';

/** A table of `columns` columns whose rows (the header first) have these many written cells. */
const table = (columns: number, rows: readonly number[]): Table => ({
  type: 'table',
  align: Array.from({ length: columns }, (): AlignType => 'right'),
  children: rows.map((cells) => ({ type: 'tableRow', children: Array.from({ length: cells }, () => ({ type: 'tableCell', children: [{ type: 'text', value: 'a' }] })) })),
});

const root = (...children: Root['children']): Root => ({ type: 'root', children });
const uncounted = (node: Table): Table => ({ type: 'table', children: node.children });

describe('remarkTableFillCap (short rows are filled with empty cells up to the columns in align)', () => {
  it('keeps a table whose rows are full', () => {
    const tree = root(
      table(
        40,
        Array.from({ length: 100 }, () => 40),
      ),
    );
    expect(remarkTableFillCap()(tree)).toEqual(tree);
  });

  it('fills up to MAX_FILLED_CELLS cells however few are written', () => {
    const atCap = table(MAX_FILLED_CELLS / 2 + 1, [1, 1]);
    const past = table(MAX_FILLED_CELLS / 2 + 1, [1, 1, 1]);
    expect(remarkTableFillCap()(root(atCap, past))).toEqual(root(atCap, uncounted(past)));
  });

  it('fills as many cells as are written past that', () => {
    const atCap = table(100, [100, 50, 50, 0]);
    const past = table(100, [100, 50, 49, 0]);
    expect(remarkTableFillCap()(root(atCap, past))).toEqual(root(atCap, uncounted(past)));
  });

  it('does not let a row longer than the header pay for the short ones', () => {
    const long = table(1, [1, 500]);
    const mixed = table(50, [50, 500, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
    expect(remarkTableFillCap()(root(long, mixed))).toEqual(root(long, uncounted(mixed)));
  });

  it('reaches a table inside other blocks and leaves the rest alone', () => {
    const past = table(
      100,
      Array.from({ length: 10 }, () => 1),
    );
    const tree = (inner: Table): Root => root({ type: 'blockquote', children: [{ type: 'list', children: [{ type: 'listItem', children: [inner] }] }] }, { type: 'code', value: 'x' });
    expect(remarkTableFillCap()(tree(past))).toEqual(tree(uncounted(past)));
  });

  it('leaves a table without align as it is', () => {
    const tree = root(uncounted(table(3, [3, 1])));
    expect(remarkTableFillCap()(tree)).toEqual(tree);
  });
});
