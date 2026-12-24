import { describe, expect, it } from 'vitest';
import { overlaps } from '../_diagram-svg/geometry';
import type { Box, Point } from '../_diagram-svg/graph-layout';
import { layoutRelations, type RelationLayout, type RelationLayoutInput } from './relation-layout';

const table = { width: 120, height: 72 };
const label = { width: 60, height: 16 };
const DIRECTIONS = ['right', 'down'] as const;

/** mulberry32: the same seed gives the same tables. */
const randomFrom = (seed: number) => {
  let state = seed;
  return (below: number): number => {
    state = (state + 0x6d2b79f5) | 0;
    const mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    const more = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return Math.floor((((more ^ (more >>> 14)) >>> 0) / 4294967296) * below);
  };
};

const randomInput = (seed: number, direction: 'down' | 'right'): RelationLayoutInput => {
  const below = randomFrom(seed);
  const tables = Array.from({ length: 1 + below(20) }, () => ({ width: 40 + below(400), height: 44 + below(900) }));
  const relations = Array.from({ length: below(31) }, () => ({
    from: below(tables.length),
    to: below(tables.length),
    label: below(2) === 0 ? undefined : { width: 12 + below(156), height: 16 * (1 + below(3)) },
  }));
  return { direction, tables, relations };
};

/** Small tables and wide labels: a label stands out of the column of tables that it is placed in. */
const narrowInput = (seed: number, direction: 'down' | 'right'): RelationLayoutInput => {
  const below = randomFrom(seed);
  const tables = Array.from({ length: 4 + below(17) }, () => ({ width: 40 + below(40), height: 52 }));
  const relations = Array.from({ length: 4 + below(27) }, () => ({ from: below(tables.length), to: below(tables.length), label: below(3) === 0 ? undefined : { width: 176, height: 56 } }));
  return { direction, tables, relations };
};

const segmentsOf = (points: readonly Point[]): readonly (readonly [Point, Point])[] => points.slice(1).map((to, index) => [points[index] ?? to, to]);

/** Whether a line runs through the inside of a box; along its edge does not count. */
const cutsInto = ([a, b]: readonly [Point, Point], { x, y, width, height }: Box): boolean => {
  const inside = 0.5;
  /** The part of the line, from 0 to 1, that is between two sides. */
  const between = (from: number, to: number, low: number, high: number): readonly [number, number] => {
    if (from === to) return from > low && from < high ? [0, 1] : [1, 0];
    const [first, second] = [(low - from) / (to - from), (high - from) / (to - from)];
    return [Math.min(first, second), Math.max(first, second)];
  };
  const across = between(a.x, b.x, x + inside, x + width - inside);
  const down = between(a.y, b.y, y + inside, y + height - inside);
  return Math.max(across[0], down[0], 0) < Math.min(across[1], down[1], 1);
};

const isOnEdge = ({ x, y }: Point, box: Box): boolean => {
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.01;
  const within = (value: number, start: number, size: number): boolean => value >= start - 0.01 && value <= start + size + 0.01;
  return ((near(x, box.x) || near(x, box.x + box.width)) && within(y, box.y, box.height)) || ((near(y, box.y) || near(y, box.y + box.height)) && within(x, box.x, box.width));
};

/** Beside the straight piece its line has past the table's side, and no more than a fan of lines away from that side. */
const isAtItsEnd = ([port, knee, tip]: readonly Point[], count: Box, direction: 'down' | 'right'): boolean => {
  if (port === undefined || knee === undefined || tip === undefined) return false;
  const [along, across, length, thickness] = direction === 'right' ? (['x', 'y', 'width', 'height'] as const) : (['y', 'x', 'height', 'width'] as const);
  const [start, end] = [Math.min(knee[along], tip[along]), Math.max(knee[along], tip[along])];
  const gap = knee[across] - count[across] - count[thickness];
  return knee[across] === tip[across] && gap > 0 && gap < 4 && count[along] >= start && count[along] + count[length] <= end && Math.abs(knee[along] - port[along]) <= 24.01;
};

const faultsOf = (input: RelationLayoutInput, layout: RelationLayout): readonly string[] => {
  const counts = layout.relations.flatMap((relation) => relation.counts);
  const labels = layout.relations.flatMap((relation) => (relation.label === undefined ? [] : [relation.label]));
  const texts = [...counts, ...labels];
  const points = layout.relations.flatMap((relation) => relation.points);
  const outside = [...layout.tables, ...texts, ...points.map((point) => ({ ...point, width: 0, height: 0 }))].filter(
    ({ x, y, width, height }) => !(x >= -0.01 && y >= -0.01 && x + width <= layout.width + 0.01 && y + height <= layout.height + 0.01),
  );
  const found = {
    'relation missing': layout.relations.length !== input.relations.length,
    'outside the drawing': outside.length > 0,
    'tables overlap': layout.tables.some((a, i) => layout.tables.some((b, j) => i < j && overlaps(a, b))),
    'text on a table': texts.some((text) => layout.tables.some((box) => overlaps(text, box))),
    'text on text': texts.some((a, i) => texts.some((b, j) => i < j && overlaps(a, b))),
    'line through a table': layout.relations.some((relation) => segmentsOf(relation.points).some((segment) => layout.tables.some((box) => cutsInto(segment, box)))),
    'line behind a text of another': layout.relations.some((relation, i) =>
      layout.relations.some(
        (other, j) => i !== j && [...other.counts, ...(other.label === undefined ? [] : [other.label])].some((text) => segmentsOf(relation.points).some((segment) => cutsInto(segment, text))),
      ),
    ),
    'end off its table': layout.relations.some(({ points: line }, index) => {
      const { from, to } = input.relations[index] ?? { from: -1, to: -1 };
      const [start, end] = [line[0], line.at(-1)];
      const [first, last] = [layout.tables[from], layout.tables[to]];
      return start === undefined || end === undefined || first === undefined || last === undefined || !isOnEdge(start, first) || !isOnEdge(end, last);
    }),
    'count away from its end': layout.relations.some(({ points: line, counts: [from, to] }) => !isAtItsEnd(line, from, input.direction) || !isAtItsEnd(line.toReversed(), to, input.direction)),
  };
  return Object.entries(found).flatMap(([name, isFound]) => (isFound ? [name] : []));
};

const plain = (from: number, to: number) => ({ from, to, label: undefined });

describe.each(DIRECTIONS)('layoutRelations, %s', (direction) => {
  it.each<readonly [string, RelationLayoutInput]>([
    ['one relation', { direction, tables: [table, table], relations: [{ from: 0, to: 1, label }] }],
    ['three between the same two', { direction, tables: [table, table], relations: [{ from: 0, to: 1, label }, plain(0, 1), plain(1, 0)] }],
    ['a relation to itself', { direction, tables: [table], relations: [{ from: 0, to: 0, label }] }],
    ['two to itself beside others', { direction, tables: [table, table], relations: [{ from: 0, to: 0, label }, plain(0, 0), { from: 0, to: 1, label }, plain(1, 0)] }],
    ['a cycle', { direction, tables: [table, table, table], relations: [plain(0, 1), plain(1, 2), plain(2, 0)] }],
    ['more ends than a side holds', { direction, tables: [table, table], relations: Array.from({ length: 30 }, () => ({ from: 0, to: 1, label })) }],
    ['thirty to itself', { direction, tables: [table], relations: Array.from({ length: 30 }, () => ({ from: 0, to: 0, label })) }],
    ['tables with no relation', { direction, tables: [table, table, table], relations: [] }],
  ])('keeps texts apart and lines on their tables: %s', (_name, input) => {
    expect(faultsOf(input, layoutRelations(input))).toEqual([]);
  });

  it.each([
    ['tables of any size', randomInput],
    ['small tables with wide labels', narrowInput],
  ])('keeps to it for random %s up to the limits', (_name, inputOf) => {
    const faults = Array.from({ length: 150 }, (_, seed) => {
      const input = inputOf(seed, direction);
      return { seed, faults: faultsOf(input, layoutRelations(input)) };
    });
    expect(faults.filter((one) => one.faults.length > 0)).toEqual([]);
  });

  it('gives the same drawing for the same input', () => {
    const input = randomInput(7, direction);
    expect(layoutRelations(input)).toEqual(layoutRelations(input));
  });
});

describe('layoutRelations', () => {
  const pair = { tables: [table, table], relations: [plain(0, 1)] };

  it('draws a table without relations at its own size, with nothing around it', () => {
    expect(layoutRelations({ direction: 'right', tables: [table], relations: [] })).toEqual({ ...table, tables: [{ x: 0, y: 0, ...table }], relations: [] });
  });

  it('puts the second table to the right, or below', () => {
    const [left, right] = layoutRelations({ ...pair, direction: 'right' }).tables;
    const [top, bottom] = layoutRelations({ ...pair, direction: 'down' }).tables;
    expect([left?.y, (right?.x ?? 0) > (left?.x ?? 0) + table.width]).toEqual([right?.y, true]);
    expect([top?.x, (bottom?.y ?? 0) > (top?.y ?? 0) + table.height]).toEqual([bottom?.x, true]);
  });

  it('draws the only relation of two equal tables straight', () => {
    const { relations } = layoutRelations({ ...pair, direction: 'right' });
    expect(new Set(relations[0]?.points.map(({ y }) => y.toFixed(3))).size).toBe(1);
  });
});
