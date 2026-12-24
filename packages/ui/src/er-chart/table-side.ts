import { centreOf } from '../_diagram-svg/geometry';
import type { Box, Point } from '../_diagram-svg/graph-layout';

// Relations run sideways here; relation-layout.ts swaps x and y for `down`.

export type Size = { readonly width: number; readonly height: number };
export type DrawnRelation = {
  readonly points: readonly Point[];
  /** Where the counts of the two ends go: from, then to. */
  readonly counts: readonly [Box, Box];
  readonly label?: Box | undefined;
};

/** Between a count and what is next to it along its line. */
const COUNT_GAP = 4;
/** Between a count and its line, and between a count and the line above it. */
const LINE_GAP = 3;
/** Where lines spread out when a side of the table is too short for them. */
const FAN = 24;
/** How far a relation of a table to itself turns past its counts. */
const LOOP_DEPTH = 12;
const LABEL_GAP = 4;

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
/** What a line takes of a side, with its count above it. */
export const lineHeight = (count: Size): number => count.height + LINE_GAP * 2;
export const loopHeight = (count: Size, label: Size | undefined): number => Math.max(lineHeight(count) * 2, (label?.height ?? 0) + LABEL_GAP * 2);

/** What is left free beside a table for its counts; `fan` is the part next to the table. */
type Gutter = { readonly length: number; readonly fan: number };
/** A table with the room its lines, counts and loops need around it. */
export type Footprint = Size & { readonly table: Size; readonly before: number; readonly gutter: Gutter };

/** `lines` is how many ends of relations to other tables it has; `loops` are the labels of the relations to itself. */
export const footprintOf = (table: Size, count: Size, lines: number, loops: readonly (Size | undefined)[]): Footprint => {
  if (lines + loops.length === 0) return { ...table, table, before: 0, gutter: { length: 0, fan: 0 } };

  const stack = lines * lineHeight(count) + sum(loops.map((label) => loopHeight(count, label)));
  const fan = stack > table.height ? FAN : 0;
  const length = fan + count.width + COUNT_GAP * 2;
  const before = lines > 0 ? length : 0;
  const reach = loops.length === 0 ? 0 : LOOP_DEPTH + Math.max(...loops.map((label) => (label === undefined ? 0 : label.width + LABEL_GAP)));
  // The count of the first line reaches over the top of the stack by half its height.
  return { width: before + table.width + length + reach, height: Math.max(table.height, stack + count.height), table, before, gutter: { length, fan } };
};

export const tableIn = (room: Box, { table, before }: Footprint): Box => ({ x: room.x + before, y: room.y + (room.height - table.height) / 2, ...table });

export type TableSide = {
  readonly table: Box;
  readonly gutter: Gutter;
  readonly side: 'before' | 'after';
  readonly count: Size;
  /** What each line or loop takes of the side, from the top. */
  readonly heights: readonly number[];
};

/** The middle of each line or loop of a side, stacked around the middle of the table. */
export const middlesOf = ({ table, heights }: TableSide): readonly number[] => {
  const top = centreOf(table).y - sum(heights) / 2;
  return heights.map((height, index) => top + sum(heights.slice(0, index)) + height / 2);
};

/** An end of a line: from the table to where its count has passed. */
export type LineEnd = { readonly points: readonly [Point, Point, Point]; readonly count: Box };

export const lineEndAt = ({ table, gutter, side, count, heights }: TableSide, y: number): LineEnd => {
  const middle = centreOf(table).y;
  const squeeze = Math.min(1, table.height / sum(heights));
  const away = (by: number): number => (side === 'after' ? table.x + table.width + by : table.x - by);
  const [knee, tip] = [away(gutter.fan), away(gutter.length)];
  return {
    points: [
      { x: away(0), y: middle + (y - middle) * squeeze },
      { x: knee, y },
      { x: tip, y },
    ],
    count: { x: (knee + tip - count.width) / 2, y: y - LINE_GAP - count.height, ...count },
  };
};

/** A relation of a table to itself: out on the `after` side, and back in below. */
export const loopAt = (side: TableSide, middle: number, label: Size | undefined): DrawnRelation => {
  const half = lineHeight(side.count) / 2;
  const [out, back] = [lineEndAt(side, middle - half), lineEndAt(side, middle + half)];
  const turn = out.points[2].x + LOOP_DEPTH;
  return {
    points: [...out.points, { x: turn, y: middle - half }, { x: turn, y: middle + half }, ...back.points.toReversed()],
    counts: [out.count, back.count],
    label: label === undefined ? undefined : { x: turn + LABEL_GAP, y: middle - label.height / 2, ...label },
  };
};
