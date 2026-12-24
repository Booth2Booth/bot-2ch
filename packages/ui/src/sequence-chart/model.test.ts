// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { sequenceModel, sequenceTable, type SequenceInput, type SequenceModel, type SequenceStep } from './model';

const times = <T>(count: number, make: (index: number) => T): readonly T[] => Array.from({ length: count }, (_, index) => make(index));
const participants = (count: number, label = (index: number): string => `P${index}`) => times(count, (index) => ({ id: `p${index}`, label: label(index) }));
const message = (from: number, to: number, label = 'm', line?: 'solid' | 'dashed'): SequenceStep => ({ kind: 'message', from: `p${from}`, to: `p${to}`, label, line });
const note = (over: readonly number[], text = 'n'): SequenceStep => ({ kind: 'note', over: over.map((index) => `p${index}`), text });

const LONG_LABEL = 'あ'.repeat(40);
const LONG_NOTE = 'あ'.repeat(120);

type Row = SequenceModel['rows'][number];
type Box = Row['text'];

/** Everything a row draws, as one box: its text, its line or its frame. */
const extentOf = (row: Row): Box => {
  switch (row.kind) {
    case 'message': {
      const x = Math.min(row.from, row.to, row.text.x);
      return { x, y: row.text.y, width: Math.max(row.from, row.to, row.text.x + row.text.width) - x, height: row.y - row.text.y };
    }
    case 'self':
      return { x: row.x, y: row.text.y, width: Math.max(row.loop.width, row.text.x + row.text.width - row.x), height: row.y + row.loop.height - row.text.y };
    case 'note':
      return row.frame;
  }
};

/** The first line under the text of a row: its arrow, or the bottom of its frame. */
const lineTopOf = (row: Row): number => (row.kind === 'note' ? row.frame.y + row.frame.height : row.y);

const expectSound = (model: SequenceModel): void => {
  const lifelines = model.heads.map(({ x }) => x);
  for (const [index, row] of model.rows.entries()) {
    const { x, y, width, height } = extentOf(row);
    const above = model.rows[index - 1];
    const top = above === undefined ? model.lifeline.top : extentOf(above).y + extentOf(above).height;
    expect(y).toBeGreaterThan(top);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(model.width);
    expect(y + height).toBeLessThan(model.lifeline.bottom);
    expect(row.text.width).toBeGreaterThan(0);
    expect(lineTopOf(row)).toBeGreaterThan(row.text.y + row.text.height);
  }
  expect(model.lifeline.bottom).toBeLessThanOrEqual(model.height);
  expect(lifelines.every((x, index) => index === 0 || x > (lifelines[index - 1] ?? 0))).toBe(true);
  for (const [index, { frame }] of model.heads.entries()) {
    expect(frame.x).toBeGreaterThanOrEqual(0);
    expect(frame.x + frame.width).toBeLessThan(model.heads[index + 1]?.frame.x ?? model.width + 1);
  }
};

const rowsOf = (input: SequenceInput): readonly Row[] => {
  const model = sequenceModel(input);
  expectSound(model);
  return model.rows;
};
const headXs = (input: SequenceInput): readonly number[] => sequenceModel(input).heads.map(({ x }) => x);

const expectBetween = ({ text }: Row, left = 0, right = 0): void => {
  expect(text.x).toBeGreaterThan(left);
  expect(text.x + text.width).toBeLessThan(right);
};

describe('sequenceModel', () => {
  it('keeps the label of a message between neighbours between their two lifelines, in both directions', () => {
    const input = { participants: participants(3), steps: [message(0, 1, LONG_LABEL), message(2, 1, LONG_LABEL)] };
    const [first, second, third] = headXs(input);
    const [right, left] = rowsOf(input);
    if (right === undefined || left === undefined) throw new Error('no rows');
    expectBetween(right, first, second);
    expectBetween(left, second, third);
    expect(right).toMatchObject({ kind: 'message', from: first, to: second });
    expect(left).toMatchObject({ kind: 'message', from: third, to: second });
  });

  it('widens the gaps by what the labels in them need, not evenly', () => {
    const [first = 0, second = 0, third = 0] = headXs({ participants: participants(3), steps: [message(0, 1, LONG_LABEL), message(1, 2)] });
    expect(second - first).toBeGreaterThan(third - second);
  });

  it('keeps the label of a message between distant participants within the sum of the gaps', () => {
    const input = { participants: participants(3, () => 'a'), steps: [message(2, 0, LONG_LABEL)] };
    const [first, , third] = headXs(input);
    const [row] = rowsOf(input);
    if (row === undefined) throw new Error('no row');
    expect(row).toMatchObject({ kind: 'message', from: third, to: first });
    expectBetween(row, first, third);
  });

  it('keeps a message to oneself, and a long note over one, off the lifelines beside it', () => {
    const steps = [message(1, 1, LONG_LABEL), note([1], LONG_NOTE)];
    const [first, , third] = headXs({ participants: participants(3), steps });
    const rows = rowsOf({ participants: participants(3), steps });
    expect(rows).toHaveLength(2);
    for (const { x, width } of rows.map(extentOf)) {
      expect(x).toBeGreaterThan(first ?? 0);
      expect(x + width).toBeLessThan(third ?? 0);
    }
  });

  it.each([
    ['first', 0],
    ['last', 1],
  ])('keeps a message to oneself and a long note of the %s participant inside', (_name, index) => {
    expect(rowsOf({ participants: participants(2), steps: [message(index, index, LONG_LABEL), note([index], LONG_NOTE)] })).toHaveLength(2);
  });

  it('spans the lifelines of both participants with a note over two, in either order', () => {
    const steps = [note([2, 0], LONG_NOTE), note([0, 2], LONG_NOTE)];
    const [first = 0, , third = 0] = headXs({ participants: participants(3), steps });
    for (const row of rowsOf({ participants: participants(3), steps })) {
      const { x, width } = extentOf(row);
      expect(x).toBeLessThan(first);
      expect(x + width).toBeGreaterThan(third);
      expect(row.text.x).toBeGreaterThan(x);
      expect(row.text.x + row.text.width).toBeLessThan(x + width);
    }
  });

  it('numbers the messages from 1 and leaves the notes out', () => {
    const rows = rowsOf({ participants: participants(2), steps: [message(0, 1, 'a'), note([0], 'b'), message(1, 1, 'c')] });
    expect(rows.map(({ block }) => block.lines.join(''))).toEqual(['1. a', 'b', '2. c']);
  });

  it('draws a line solid unless told otherwise', () => {
    const rows = rowsOf({ participants: participants(2), steps: [message(0, 1), message(0, 1, 'm', 'dashed'), message(1, 1, 'm', 'dashed')] });
    expect(rows.map((row) => (row.kind === 'note' ? undefined : row.line))).toEqual(['solid', 'dashed', 'dashed']);
  });

  it.each([
    ['one participant and one note', { participants: participants(1), steps: [note([0])] }],
    [
      '8 participants and 50 steps of the longest texts',
      { participants: participants(8, () => LONG_LABEL), steps: times(50, (i) => (i % 5 === 4 ? note([i % 8, (i + 3) % 8], LONG_NOTE) : message(i % 8, (i * 3) % 8, LONG_LABEL))) },
    ],
    ['50 of the longest notes', { participants: participants(8), steps: times(50, (i) => note([i % 8], LONG_NOTE)) }],
    ['50 messages to oneself', { participants: participants(8), steps: times(50, (i) => message(i % 8, i % 8, 'W'.repeat(40))) }],
  ])('lays out %s without overlaps, the same each time', (_name, input) => {
    expect(rowsOf(input)).toHaveLength(input.steps.length);
    expect(sequenceModel(input)).toEqual(sequenceModel(input));
  });

  it('takes ids that every object has as ordinary ids', () => {
    const drawn = (a: string, b: string): SequenceModel =>
      sequenceModel({
        participants: [
          { id: a, label: 'a' },
          { id: b, label: 'b' },
        ],
        steps: [
          { kind: 'message', from: a, to: b, label: 'm' },
          { kind: 'note', over: [b], text: 'n' },
        ],
      });
    expect(drawn('__proto__', 'constructor')).toEqual(drawn('x', 'y'));
  });
});

describe('sequenceTable', () => {
  it('has a row per step: messages with their number, notes with whom they are over', () => {
    const steps = [message(0, 1, 'a'), note([1, 0], 'b'), note([1], 'c'), message(1, 1, 'd')];
    expect(sequenceTable({ participants: participants(2), steps })).toEqual({
      columns: ['番号', '元', '先', '内容'],
      rows: [
        ['1', 'P0', 'P1', 'a'],
        ['', 'P1 と P0', '', 'b'],
        ['', 'P1', '', 'c'],
        ['2', 'P1', 'P1', 'd'],
      ],
    });
  });
});
