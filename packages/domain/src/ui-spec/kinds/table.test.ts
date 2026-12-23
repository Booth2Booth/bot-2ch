import { describe, expect, it } from 'vitest';

import { tableKind } from './table';

const columns = (count: number) => Array.from({ length: count }, (_, i) => ({ label: `c${i}` }));
const rows = (rowCount: number, columnCount: number) => Array.from({ length: rowCount }, () => Array.from({ length: columnCount }, () => 1));
const issuesOf = (value: unknown) => {
  const result = tableKind.props.safeParse(value);
  return result.success ? [] : result.error.issues.map(({ path, message }) => ({ path, message }));
};

describe('Table', () => {
  it('counts the columns and rows and names the columns in the summary', () => {
    expect(tableKind.summarize({ title: 't', columns: [{ label: 'a' }, { label: 'b' }], rows: [['x', 1]] }, [])).toBe('Table「t」2 列 / 1 行: a, b');
  });

  it('takes 10 columns and 100 rows, text of 200 characters, an empty cell and both alignments', () => {
    expect(issuesOf({ title: 't'.repeat(80), columns: columns(10), rows: rows(100, 10) })).toEqual([]);
    expect(
      issuesOf({
        title: 't',
        columns: [
          { label: 'x'.repeat(40), align: 'start' },
          { label: 'b', align: 'end' },
        ],
        rows: [['x'.repeat(200), '']],
      }),
    ).toEqual([]);
  });

  it('refuses a row whose cells do not match the columns, at that row', () => {
    expect(issuesOf({ title: 't', columns: columns(2), rows: [[1, 2], [1], [1, 2, 3]] })).toEqual([
      { path: ['rows', 1], message: 'has 1 cells, but the table has 2 columns' },
      { path: ['rows', 2], message: 'has 3 cells, but the table has 2 columns' },
    ]);
  });

  it('reports a short row as a custom issue, not as one of zod', () => {
    const result = tableKind.props.safeParse({ title: 't', columns: columns(2), rows: [[1]] });
    expect(result.error?.issues.map(({ code }) => code)).toEqual(['custom']);
  });

  it('shows text and numbers in its example', () => {
    expect(tableKind.example.elements['table']?.props).toMatchObject({
      rows: [
        ['月', '父', 12],
        ['火', '母', 8],
      ],
    });
  });

  it.each([
    ['an empty title', { title: '', columns: columns(1), rows: rows(1, 1) }],
    ['a title of 81 characters', { title: 't'.repeat(81), columns: columns(1), rows: rows(1, 1) }],
    ['no columns', { title: 't', columns: [], rows: [[]] }],
    ['11 columns', { title: 't', columns: columns(11), rows: rows(1, 11) }],
    ['no rows', { title: 't', columns: columns(1), rows: [] }],
    ['101 rows', { title: 't', columns: columns(1), rows: rows(101, 1) }],
    ['an empty column label', { title: 't', columns: [{ label: '' }], rows: rows(1, 1) }],
    ['a column label of 41 characters', { title: 't', columns: [{ label: 'x'.repeat(41) }], rows: rows(1, 1) }],
    ['an unknown alignment', { title: 't', columns: [{ label: 'a', align: 'center' }], rows: rows(1, 1) }],
    ['a cell of 201 characters', { title: 't', columns: columns(1), rows: [['x'.repeat(201)]] }],
    ['a cell that is not a number', { title: 't', columns: columns(1), rows: [[Number.NaN]] }],
    ['a null cell', { title: 't', columns: columns(1), rows: [[null]] }],
  ])('refuses %s', (_name, value) => {
    expect(tableKind.props.safeParse(value).success).toBe(false);
  });
});
