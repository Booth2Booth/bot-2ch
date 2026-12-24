import { createBucketQueue } from './bucket-queue';
import { type Grid, pointAt, type Spot } from './route-grid';
import type { Point } from './graph-layout';

/** What a turn costs, in pixels of line: fewer corners read better than a shorter way. */
const TURN = 24;

/** The search steps a drawing may still spend: counted, never timed, so server and browser stop at the same line. */
export type Budget = { readonly take: () => boolean };

export const createBudget = (steps: number): Budget => {
  let left = steps;
  const take = (): boolean => {
    if (left <= 0) return false;
    left = left - 1;
    return true;
  };
  return { take };
};

/** The least a route still has to run: no detour is shorter than the way there at right angles. */
const remainingTo = (targets: readonly Point[]) => {
  const [txs, tys] = [targets.map(({ x }) => x), targets.map(({ y }) => y)];
  return (x: number, y: number): number => {
    let least = Number.POSITIVE_INFINITY;
    for (let at = 0; at < txs.length; at = at + 1) {
      const [dx, dy] = [Math.abs((txs[at] ?? 0) - x), Math.abs((tys[at] ?? 0) - y)];
      // Off both of the target's lines, there is a turn still to make.
      least = Math.min(least, dx + dy + (dx > 0 && dy > 0 ? TURN : 0));
    }
    return least;
  };
};

/** What the step between two neighbouring spots costs; 0 off the grid and through a wall. */
const priceOf = ({ xs, ys, across, down }: Grid, column: number, row: number, toColumn: number, toRow: number): number => {
  const [x, y] = [xs[toColumn], ys[toRow]];
  if (x === undefined || y === undefined) return 0;

  const weights = row === toRow ? across : down;
  const length = Math.abs(x - (xs[column] ?? 0)) + Math.abs(y - (ys[row] ?? 0));
  return length * (weights[Math.min(row, toRow) * xs.length + Math.min(column, toColumn)] ?? 0);
};

const spotOf = (state: number, width: number): Spot => {
  const at = Math.floor(state / 4);
  return { column: at % width, row: Math.floor(at / width), heading: state % 4 };
};

/** The states reached and not yet expanded, with the cheapest way found to each. */
const createFrontier = ({ xs, ys }: Grid, remaining: (x: number, y: number) => number) => {
  const states = xs.length * ys.length * 4;
  const [costs, parents] = [new Float64Array(states).fill(Number.POSITIVE_INFINITY), new Int32Array(states).fill(-1)];
  const open = createBucketQueue();
  const costOf = (state: number): number => costs[state] ?? 0;
  const reach = (column: number, row: number, heading: number, cost: number, from: number): void => {
    const state = (row * xs.length + column) * 4 + heading;
    if (cost >= costOf(state)) return;

    costs[state] = cost;
    parents[state] = from;
    open.add(Math.floor(cost + remaining(xs[column] ?? 0, ys[row] ?? 0)), state);
  };
  const trace = (state: number): readonly Spot[] => {
    const before = parents[state] ?? -1;
    return before < 0 ? [spotOf(state, xs.length)] : [...trace(before), spotOf(state, xs.length)];
  };
  return { reach, costOf, trace, take: open.take };
};

/**
 * A* over the grid from any of `starts` to any of `goals`, never doubling back.
 * Returns the spots passed, or `undefined` when everything is walled off or `budget` runs out.
 */
export const findRoute = (grid: Grid, starts: readonly Spot[], goals: readonly Spot[], budget: Budget): readonly Spot[] | undefined => {
  const width = grid.xs.length;
  const ends = new Set(goals.map(({ column, row }) => row * width + column));
  const remaining = remainingTo(goals.map((goal) => pointAt(grid, goal)));

  const frontier = createFrontier(grid, remaining);
  /** One step from the spot of `state` towards `heading`. */
  const step = (state: number, column: number, row: number, heading: number): void => {
    const by = heading < 2 ? 1 : -1;
    const sideways = heading % 2 === 0;
    const toColumn = sideways ? column + by : column;
    const toRow = sideways ? row : row + by;
    const price = priceOf(grid, column, row, toColumn, toRow);
    if (price === 0) return;
    frontier.reach(toColumn, toRow, heading, frontier.costOf(state) + price + (heading === state % 4 ? 0 : TURN), state);
  };
  for (const { column, row, heading } of starts) frontier.reach(column, row, heading, 0, -1);
  for (let state = frontier.take(); state !== undefined && budget.take(); state = frontier.take()) {
    const at = Math.floor(state / 4);
    if (ends.has(at)) return frontier.trace(state);
    const back = ((state % 4) + 2) % 4;
    for (let heading = 0; heading < 4; heading = heading + 1) if (heading !== back) step(state, at % width, Math.floor(at / width), heading);
  }
  return undefined;
};
