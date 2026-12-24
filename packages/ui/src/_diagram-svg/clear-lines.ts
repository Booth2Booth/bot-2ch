import { type Budget, createBudget, findRoute } from './find-route';
import { createGrid, type Grid, HEADINGS, pointAt, type Spot, withLine } from './route-grid';
import { centreOf, clip, EPSILON } from './geometry';
import type { Box, GraphInput, GraphLayout, Point } from './graph-layout';

type Line = GraphLayout['edges'][number];
type Edge = GraphInput['edges'][number];

/** How far a detour leaves a node, or passes a title, before it may turn. */
const STUB = 10;
/** Two ends on one side of a node closer than this read as one. */
const PORT_SPACE = 8;
/** What all the detours of one drawing may search; diagrams of 20 nodes and 30 lines were seen to use under 3,000. */
const SEARCH_STEPS = 40_000;

const goesThrough = (points: readonly Point[], boxes: readonly Box[]): boolean => points.slice(1).some((to, at) => boxes.some((box) => clip(points[at] ?? to, to, box) !== undefined));

type Port = { readonly on: Point; readonly out: Point; readonly heading: number };

/** The middle of each side of `box`, and the point a stub's length out from it. */
const portsOf = (box: Box): readonly Port[] => {
  const { x, y } = centreOf(box);
  return HEADINGS.map((way, heading) => {
    const on = { x: x + (way.x * box.width) / 2, y: y + (way.y * box.height) / 2 };
    return { on, out: { x: on.x + way.x * STUB, y: on.y + way.y * STUB }, heading };
  });
};

/** A port whose way out crosses another box is no use. */
const openPorts = (box: Box, obstacles: readonly Box[]): readonly Port[] => {
  const others = obstacles.filter((other) => other !== box);
  return portsOf(box).filter(({ on, out }) => !goesThrough([on, out], others));
};

const spotAt = ({ xs, ys }: Grid, { x, y }: Point, heading: number): Spot => ({ column: xs.indexOf(x), row: ys.indexOf(y), heading });

const stubsOf = (grid: Grid, ports: readonly Port[]): readonly Spot[] => ports.map(({ out, heading }) => spotAt(grid, out, heading));

const same = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) <= EPSILON && Math.abs(a.y - b.y) <= EPSILON;

/** The port a route starts or ends at, given the spot it left or reached the ports by. */
const portAt = (grid: Grid, ports: readonly Port[], spot: Spot | undefined): Point | undefined => (spot === undefined ? undefined : ports.find(({ out }) => same(out, pointAt(grid, spot)))?.on);

/** Drops the points a straight line runs through, keeping `keep`. */
const straighten = (points: readonly Point[], keep: Point | undefined): readonly Point[] =>
  points.filter((point, at) => {
    const before = points[at - 1];
    const after = points[at + 1];
    if (before === undefined || after === undefined || (keep !== undefined && same(point, keep))) return true;
    return !((before.x === point.x && point.x === after.x) || (before.y === point.y && point.y === after.y));
  });

const directRoute = (grid: Grid, from: readonly Port[], to: readonly Port[], budget: Budget): readonly Point[] | undefined => {
  const spots = findRoute(grid, stubsOf(grid, from), stubsOf(grid, to), budget);
  const start = portAt(grid, from, spots?.[0]);
  const end = portAt(grid, to, spots?.at(-1));
  if (spots === undefined || start === undefined || end === undefined) return undefined;
  return straighten([start, ...spots.map((spot) => pointAt(grid, spot)), end], undefined);
};

/** Both halves set out from the label. A route never turns back, so facing away from the first keeps the second off it. */
const routeThrough = (grid: Grid, from: readonly Port[], to: readonly Port[], centre: Point, budget: Budget): readonly Point[] | undefined => {
  const here = HEADINGS.map((_, heading) => spotAt(grid, centre, heading));
  const back = findRoute(grid, here, stubsOf(grid, from), budget);
  if (back === undefined) return undefined;
  const taken = back[1]?.heading;
  const on = findRoute(grid, taken === undefined ? here : [spotAt(grid, centre, (taken + 2) % 4)], stubsOf(grid, to), budget);
  const start = portAt(grid, from, back.at(-1));
  const end = portAt(grid, to, on?.at(-1));
  if (on === undefined || start === undefined || end === undefined) return undefined;
  return straighten([start, ...back.toReversed().map((spot) => pointAt(grid, spot)), ...on.slice(1).map((spot) => pointAt(grid, spot)), end], centre);
};

/** A line must not set out from where another's arrow lands, nor land where another sets out. */
const freeOf = (ports: readonly Port[], taken: readonly Point[]): readonly Port[] => {
  const free = ports.filter(({ on }) => taken.every((point) => Math.abs(point.x - on.x) + Math.abs(point.y - on.y) >= PORT_SPACE));
  return free.length === 0 ? ports : free;
};

const besides = (near: number, far: number): readonly number[] => [near - STUB, far + STUB];

const once = <T>(make: () => T): (() => T) => {
  let made: { readonly value: T } | undefined;
  return () => (made ??= { value: make() }).value;
};

/**
 * Routes again, at right angles, every line that runs through a node it does not join:
 * such a line reads as starting at what it comes out of. Labels stay where they are, and on their lines.
 * Lines are taken in input order; those still waiting when `steps` run out keep the route they had.
 */
export const clearLines = (input: GraphInput, layout: GraphLayout, steps: number = SEARCH_STEPS): GraphLayout => {
  const titles = layout.groups.map((box, index) => ({ x: box.x, y: box.y, width: input.groups[index]?.titleWidth ?? 0, height: input.groups[index]?.titleHeight ?? 0 }));
  const obstacles = [...layout.nodes, ...titles];
  const bystanders = ({ from, to }: Edge): readonly Box[] => layout.nodes.filter((_, node) => node !== from && node !== to);
  // A title in the way is `widenFrames`' business: only a node sets off a detour.
  const blocked = input.edges.flatMap((edge, index) => (goesThrough(layout.edges[index]?.points ?? [], bystanders(edge)) ? [{ edge, index }] : []));
  if (blocked.length === 0) return layout;

  const centres = [...blocked.flatMap(({ edge }) => [layout.nodes[edge.from], layout.nodes[edge.to]]), ...blocked.map(({ index }) => layout.edges[index]?.label)].flatMap((box) =>
    box === undefined ? [] : [centreOf(box)],
  );
  const lines = {
    xs: [...obstacles.flatMap(({ x, width }) => besides(x, x + width)), ...centres.map(({ x }) => x)],
    ys: [...obstacles.flatMap(({ y, height }) => besides(y, y + height)), ...centres.map(({ y }) => y)],
  };
  const labels = layout.edges.flatMap(({ label }) => (label === undefined ? [] : [label]));
  const grid = createGrid(lines, obstacles, labels);
  const budget = createBudget(steps);
  // The same grid with the titles taken down, built only if a line needs it.
  const titleless = once(() => createGrid(lines, layout.nodes, labels));
  const kept = new Map(layout.edges.map((line, index) => [index, line]));
  for (const { index } of blocked) kept.delete(index);

  // One at a time, so that each sees the lanes and ports the ones before it took.
  const rerouted = blocked.reduce<{ readonly grid: Grid; readonly lines: ReadonlyMap<number, Line> }>(
    (done, { edge, index }) => {
      const source = layout.nodes[edge.from];
      const target = layout.nodes[edge.to];
      const before = layout.edges[index];
      if (source === undefined || target === undefined || before === undefined) return done;

      const others = [...done.lines.values()];
      const from = freeOf(
        openPorts(source, obstacles),
        others.flatMap(({ points }) => points.slice(-1)),
      );
      const to = freeOf(
        openPorts(target, obstacles),
        others.flatMap(({ points }) => points.slice(0, 1)),
      );
      const { label } = before;
      const route = (on: Grid): readonly Point[] | undefined => {
        const points = label === undefined ? directRoute(on, from, to, budget) : routeThrough(on, from, to, centreOf(label), budget);
        return points === undefined || goesThrough(points, bystanders(edge)) ? undefined : points;
      };
      // Where the titles wall a line in, crossing one is better than running behind a node.
      // A line with no clear way at all keeps the one it has.
      const points = route(done.grid) ?? route(titleless());
      const line = points === undefined ? before : { ...before, points };
      return { grid: withLine(done.grid, line.points), lines: new Map([...done.lines, [index, line]]) };
    },
    { grid, lines: kept },
  );
  return { ...layout, edges: layout.edges.map((line, index) => rerouted.lines.get(index) ?? line) };
};
