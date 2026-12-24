import { describe, expect, it } from 'vitest';
import { erModel, erTable, type ERChartProps } from './model';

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
        { name: 'thread_id', key: 'foreign' },
        { name: 'no', type: 'integer', key: 'both' },
      ],
    },
  ],
  relations: [{ from: 'threads', to: 'posts', fromCount: 'one', toCount: 'zeroOrMore', label: '持つ' }],
};

const cellsOf = (props: ERChartProps, table = 0) => erModel(props).tables[table]?.cells ?? [];
const columnStarts = (props: ERChartProps): readonly number[] => cellsOf(props).flatMap(({ x, anchor }) => (anchor === 'start' ? [x] : []));

describe('erModel', () => {
  it('writes the key, the name and the type of every column', () => {
    expect(cellsOf(BOARD, 1).map(({ block }) => block.lines.join(''))).toEqual(['PK', 'id', 'text', 'FK', 'thread_id', 'PK FK', 'no', 'integer']);
  });

  it('starts the names of a table at one place, past the widest key', () => {
    const starts = (key: 'primary' | 'both') => columnStarts({ ...BOARD, entities: [{ id: 'a', label: 'a', columns: [{ name: 'x', key }, { name: 'y' }] }], relations: [] });
    const [, short, below] = starts('primary');
    const [, wide] = starts('both');
    expect(short).toBe(below);
    expect(wide).toBeGreaterThan(short ?? Number.NaN);
  });

  it('keeps no room for keys or types that no column has', () => {
    const width = (columns: ERChartProps['entities'][number]['columns']) => erModel({ ...BOARD, entities: [{ id: 'a', label: 'a', columns }], relations: [] }).width;
    const name = 'a_long_column_name';
    expect(width([{ name }])).toBeLessThan(width([{ name, type: 'text' }]));
    expect(width([{ name }])).toBeLessThan(width([{ name, key: 'primary' }]));
  });

  it('gives a row the height of its longest text', () => {
    const height = (name: string) => erModel({ ...BOARD, entities: [{ id: 'a', label: 'a', columns: [{ name }] }], relations: [] }).height;
    expect(height('あ'.repeat(40))).toBe(height('あ') + 32);
  });

  it('writes the count of each end beside it, from first', () => {
    const relation = { from: 'posts', to: 'threads', fromCount: 'oneOrMore', toCount: 'zeroOrOne' } as const;
    expect(erModel({ ...BOARD, relations: [relation] }).relations[0]?.counts.map(({ text }) => text)).toEqual(['1..*', '0..1']);
  });

  it('sets a short count against its own line when the lines run down', () => {
    const [relation] = erModel({ ...BOARD, direction: 'down' }).relations;
    const [count] = relation?.counts ?? [];
    expect(count?.anchor).toBe('end');
    expect((relation?.points[0]?.x ?? 0) - (count?.x ?? 0)).toBe(3);
  });

  it('runs to the right unless told to run down', () => {
    const isBeside = (direction?: 'down' | 'right'): boolean => {
      const [a, b] = erModel({ ...BOARD, direction }).tables;
      return (b?.box.x ?? 0) > (a?.box.x ?? 0) + (a?.box.width ?? 0);
    };
    expect([isBeside(), isBeside('right'), isBeside('down')]).toEqual([true, true, false]);
  });

  it('draws __proto__ and constructor as any other id', () => {
    const named = (a: string, b: string) => {
      const [threads, posts] = BOARD.entities;
      const entities = [
        { ...threads, id: a, label: 'x', columns: threads?.columns ?? [] },
        { ...posts, id: b, label: 'y', columns: posts?.columns ?? [] },
      ];
      return { ...BOARD, entities, relations: [{ from: a, to: b, fromCount: 'one', toCount: 'one' }] } as const;
    };
    expect(erModel(named('__proto__', 'constructor'))).toEqual(erModel(named('a', 'b')));
    expect(erTable(named('__proto__', 'constructor'))).toEqual(erTable(named('a', 'b')));
  });
});

describe('erTable', () => {
  it('lists every column, then every relation', () => {
    expect(erTable(BOARD)).toEqual({
      columns: ['テーブル', '列', '型', 'キー', '関係'],
      rows: [
        ['threads', 'id', 'text', 'PK', ''],
        ['threads', 'title', 'text', '', ''],
        ['posts', 'id', 'text', 'PK', ''],
        ['posts', 'thread_id', '', 'FK', ''],
        ['posts', 'no', 'integer', 'PK FK', ''],
        ['threads', '', '', '', '1—0..* posts（持つ）'],
      ],
    });
  });

  it('writes a relation without a label without brackets', () => {
    const relations = [{ from: 'posts', to: 'threads', fromCount: 'oneOrMore', toCount: 'zeroOrOne' }] as const;
    expect(erTable({ ...BOARD, relations }).rows.at(-1)).toEqual(['posts', '', '', '', '1..*—0..1 threads']);
  });
});
