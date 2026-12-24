import { findRoute } from './find-route';
import { createGrid, type Grid, HEADINGS, pointAt, type Spot } from './route-grid';
import { centreOf, EPSILON } from './geometry';
import type { Box, GraphInput, GraphLayout, Point } from './graph-layout';

type Line = GraphLayout['edges'][number];
type Edge = GraphInput['edges'][number];

/** How far a detour leaves a node, or passes a title, before it may turn. */
const STUB = 10;

/** Whether the segment goes through the inside of `box`, a pixel in from its border. */
const enters = (from: Point, to: Point, box: Box): boolean => {
  let first = 0;
  let last = 1;
  for (const axis of ['x', 'y'] as const) {
    const low = box[axis] + 1;
    const high = box[axis] + box[axis === 'x' ? 'width' : 'height'] - 1;
    const run = to[axis] - from[axis];
    if (run === 0 && (from[axis] <= low || from[axis] >= high)) return false;
    if (run === 0) continue;
    const a = (low - from[axis]) / run;
    const b = (high - from[axis]) / run;
    first = Math.max(first, Math.min(a, b));
    last = Math.min(last, Math.max(a, b));
  }
  return first < last;
};

const goesThrough = (points: readonly Point[], boxes: readonly Box[]): boolean => points.slice(1).some((to, at) => boxes.some((box) => enters(points[at] ?? to, to, box)));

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

const directRoute = (grid: Grid, from: readonly Port[], to: readonly Port[]): readonly Point[] | undefined => {
  const spots = findRoute(grid, stubsOf(grid, from), stubsOf(grid, to));
  const start = portAt(grid, from, spots?.[0]);
  const end = portAt(grid, to, spots?.at(-1));
  if (spots === undefined || start === undefined || end === undefined) return undefined;
  return straighten([start, ...spots.map((spot) => pointAt(grid, spot)), end], undefined);
};

/** Both halves set out from the label, so the second is kept from leaving the way the first did. */
const routeThrough = (grid: Grid, from: readonly Port[], to: readonly Port[], centre: Point): readonly Point[] | undefined => {
  const here = HEADINGS.map((_, heading) => spotAt(grid, centre, heading));
  const back = findRoute(grid, here, stubsOf(grid, from));
  const taken = back?.[1]?.heading;
  const on = findRoute(
    grid,
    here.filter(({ heading }) => heading !== taken),
    stubsOf(grid, to),
  );
  const start = portAt(grid, from, back?.at(-1));
  const end = portAt(grid, to, on?.at(-1));
  if (back === undefined || on === undefined || start === undefined || end === undefined) return undefined;
  return straighten([start, ...back.toReversed().map((spot) => pointAt(grid, spot)), ...on.slice(1).map((spot) => pointAt(grid, spot)), end], centre);
};

/**
 * Routes again, at right angles, every line that runs through a node it does not join or through a group's title:
 * such a line reads as starting at what it comes out of. Labels stay where they are, and on their lines.
 */
export const clearLines = (input: GraphInput, layout: GraphLayout): GraphLayout => {
  const titles = layout.groups.map((box, index) => ({ x: box.x, y: box.y, width: input.groups[index]?.titleWidth ?? 0, height: input.groups[index]?.titleHeight ?? 0 }));
  const obstacles = [...layout.nodes, ...titles];
  const inTheWay = ({ from, to }: Edge): readonly Box[] => [...layout.nodes.filter((_, node) => node !== from && node !== to), ...titles];
  const blocked = input.edges.flatMap((edge, index) => (goesThrough(layout.edges[index]?.points ?? [], inTheWay(edge)) ? [{ edge, index }] : []));
  if (blocked.length === 0) return layout;

  const centres = [...blocked.flatMap(({ edge }) => [layout.nodes[edge.from], layout.nodes[edge.to]]), ...blocked.map(({ index }) => layout.edges[index]?.label)].flatMap((box) =>
    box === undefined ? [] : [centreOf(box)],
  );
  const lines = {
    xs: [...obstacles.flatMap(({ x, width }) => [x - STUB, x + width + STUB]), ...centres.map(({ x }) => x)],
    ys: [...obstacles.flatMap(({ y, height }) => [y - STUB, y + height + STUB]), ...centres.map(({ y }) => y)],
  };
  const grid = createGrid(
    lines,
    obstacles,
    layout.edges.flatMap(({ label }) => (label === undefined ? [] : [label])),
  );

  const rerouted = new Map(
    blocked.flatMap(({ edge, index }): readonly (readonly [number, Line])[] => {
      const source = layout.nodes[edge.from];
      const target = layout.nodes[edge.to];
      const label = layout.edges[index]?.label;
      if (source === undefined || target === undefined) return [];
      const [from, to] = [openPorts(source, obstacles), openPorts(target, obstacles)];
      const points = label === undefined ? directRoute(grid, from, to) : routeThrough(grid, from, to, centreOf(label));
      // A line with no clear way keeps the one it has.
      if (points === undefined || goesThrough(points, inTheWay(edge))) return [];
      return [[index, label === undefined ? { points } : { points, label }]];
    }),
  );
  return { ...layout, edges: layout.edges.map((line, index) => rerouted.get(index) ?? line) };
};
