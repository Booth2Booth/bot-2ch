import type { Box, Point } from './graph-layout';

/** Kept between a detour and what it passes. */
const CLEARANCE = 4;
/** How much dearer a pixel is across another line's label. */
const OVER_LABEL = 4;
/** How much dearer a pixel is on top of another line: two lines in one lane read as one. */
const OVER_LINE = 4;

/** Right, down, left, up; the opposite of a heading is two further on. */
export const HEADINGS = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
] as const;

/** A crossing of two of the grid's lines, by the index of each, and the way the line is going there. */
export type Spot = { readonly column: number; readonly row: number; readonly heading: number };

/** The lines a detour may run along, and what a pixel of each step along them costs: 0 is blocked. */
export type Grid = { readonly xs: readonly number[]; readonly ys: readonly number[]; readonly across: Float64Array; readonly down: Float64Array };

const sortedSet = (values: readonly number[]): readonly number[] => [...new Set(values)].toSorted((a, b) => a - b);

const grown = ({ x, y, width, height }: Box): Box => ({ x: x - CLEARANCE, y: y - CLEARANCE, width: width + 2 * CLEARANCE, height: height + 2 * CLEARANCE });

export const createGrid = (lines: { readonly xs: readonly number[]; readonly ys: readonly number[] }, obstacles: readonly Box[], labels: readonly Box[]): Grid => {
  const xs = sortedSet(lines.xs);
  const ys = sortedSet(lines.ys);
  const walls = obstacles.map(grown);
  const weight = (inWalls: boolean, overLabels: number): number => (inWalls ? 0 : OVER_LABEL ** overLabels);

  // Boxes are narrowed to a row first: a grid has tens of thousands of steps.
  const across = ys.flatMap((y) => {
    const inRow = (box: Box): boolean => y > box.y && y < box.y + box.height;
    const [walled, labelled] = [walls.filter(inRow), labels.filter(inRow)];
    return xs.map((x, column) => {
      const next = xs[column + 1] ?? x;
      const crosses = (box: Box): boolean => x < box.x + box.width && next > box.x;
      return weight(walled.some(crosses), labelled.filter(crosses).length);
    });
  });
  const down = ys.flatMap((y, row) => {
    const next = ys[row + 1] ?? y;
    const inRow = (box: Box): boolean => y < box.y + box.height && next > box.y;
    const [walled, labelled] = [walls.filter(inRow), labels.filter(inRow)];
    return xs.map((x) => {
      const crosses = (box: Box): boolean => x > box.x && x < box.x + box.width;
      return weight(walled.some(crosses), labelled.filter(crosses).length);
    });
  });

  return { xs, ys, across: Float64Array.from(across), down: Float64Array.from(down) };
};

export const pointAt = ({ xs, ys }: Grid, { column, row }: { readonly column: number; readonly row: number }): Point => ({ x: xs[column] ?? 0, y: ys[row] ?? 0 });

/** Raises the cost of the steps between `a` and `b` along one of the grid's lines, `stride` apart in `weights`. */
const tollAlong = (weights: Float64Array, offsets: readonly number[], [a, b]: readonly [number, number], first: number, stride: number): void => {
  for (const [step, offset] of offsets.entries()) {
    if (offset < Math.min(a, b) || offset >= Math.max(a, b)) continue;
    const at = first + step * stride;
    weights.set([(weights[at] ?? 0) * OVER_LINE], at);
  }
};

/** A grid on which running along the line through `points` costs more. */
export const withLine = ({ xs, ys, across, down }: Grid, points: readonly Point[]): Grid => {
  const grid = { xs, ys, across: across.slice(), down: down.slice() };
  for (const [at, to] of points.slice(1).entries()) {
    const from = points[at] ?? to;
    const [row, column] = [ys.indexOf(from.y), xs.indexOf(from.x)];
    if (from.y === to.y && row >= 0) tollAlong(grid.across, xs, [from.x, to.x], row * xs.length, 1);
    if (from.x === to.x && column >= 0) tollAlong(grid.down, ys, [from.y, to.y], column, xs.length);
  }
  return grid;
};
