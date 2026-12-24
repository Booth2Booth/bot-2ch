import { createBucketQueue } from './bucket-queue';
import { type Grid, HEADINGS, pointAt, type Spot } from './route-grid';
import type { Point } from './graph-layout';

/** What a turn costs, in pixels of line: fewer corners read better than a shorter way. */
const TURN = 24;

type Step = { readonly to: Spot; readonly cost: number };

/** The steps open from a spot: straight on or a turn, never back. */
const stepsFrom = (grid: Grid, { column, row, heading }: Spot): readonly Step[] => {
  const { xs, ys } = grid;
  return HEADINGS.flatMap((way, next): readonly Step[] => {
    const to = { column: column + way.x, row: row + way.y, heading: next };
    const [x, y] = [xs[to.column], ys[to.row]];
    if (next === (heading + 2) % 4 || x === undefined || y === undefined) return [];

    const weights = way.x === 0 ? grid.down : grid.across;
    const weight = weights[Math.min(row, to.row) * xs.length + Math.min(column, to.column)] ?? 0;
    if (weight === 0) return [];
    const length = Math.abs(x - (xs[column] ?? 0)) + Math.abs(y - (ys[row] ?? 0));
    return [{ to, cost: length * weight + (next === heading ? 0 : TURN) }];
  });
};

/** The least a route still has to run: no detour is shorter than the way there at right angles. */
const remainingTo =
  (targets: readonly Point[]) =>
  ({ x, y }: Point): number =>
    Math.min(...targets.map((target) => Math.abs(target.x - x) + Math.abs(target.y - y)));

/**
 * A* over the grid from any of `starts` to any of `goals`, never doubling back.
 * Returns the spots passed, or `undefined` when everything is walled off.
 */
export const findRoute = (grid: Grid, starts: readonly Spot[], goals: readonly Spot[]): readonly Spot[] | undefined => {
  const [width, height] = [grid.xs.length, grid.ys.length];
  const stateOf = ({ column, row, heading }: Spot): number => (row * width + column) * 4 + heading;
  const spotOf = (state: number): Spot => {
    const at = Math.floor(state / 4);
    return { column: at % width, row: Math.floor(at / width), heading: state % 4 };
  };
  const ends = new Set(goals.map(({ column, row }) => row * width + column));
  const remaining = remainingTo(goals.map((goal) => pointAt(grid, goal)));

  const states = width * height * 4;
  const [costs, parents] = [new Float64Array(states).fill(Number.POSITIVE_INFINITY), new Int32Array(states).fill(-1)];
  const open = createBucketQueue();
  const reach = (spot: Spot, cost: number, from: number): void => {
    const state = stateOf(spot);
    if (cost >= (costs[state] ?? 0)) return;

    costs[state] = cost;
    parents[state] = from;
    open.add(Math.floor(cost + remaining(pointAt(grid, spot))), state);
  };
  const trace = (state: number): readonly Spot[] => {
    const before = parents[state] ?? -1;
    return before < 0 ? [spotOf(state)] : [...trace(before), spotOf(state)];
  };

  for (const start of starts) reach(start, 0, -1);
  for (let state = open.take(); state !== undefined; state = open.take()) {
    if (ends.has(Math.floor(state / 4))) return trace(state);
    for (const { to, cost } of stepsFrom(grid, spotOf(state))) reach(to, (costs[state] ?? 0) + cost, state);
  }
  return undefined;
};
