import { centreOf, chainOf, clamp, clampInto, overlaps } from './geometry';
import type { Box, GraphInput, GraphLayout, Point } from './graph-layout';

/** Half the distance between the two ends of a self loop. */
const LOOP_SPREAD = 8;
/** Kept between a node and a loop brought next to it, the roomier first. The last fits between two neighbours. */
const LOOP_GAPS = [12, 4];
/** A loop whose room is this close to its node already is left where it is. */
const LOOP_REACH = 32;

/** From the side of `node` that faces `room`, through `room`, and back. */
const loopThrough = (node: Box, room: Box): readonly Point[] => {
  const centre = centreOf(room);
  const side = clampInto(centre, node);
  const sideways = Math.abs(centre.x - side.x) >= Math.abs(centre.y - side.y);
  const axis = sideways ? 'y' : 'x';
  const size = sideways ? node.height : node.width;
  const end = (spread: number): Point => ({ ...side, [axis]: clamp(side[axis] + spread, node[axis], node[axis] + size) });
  const far = (spread: number): Point => ({ ...centre, [axis]: centre[axis] + spread });

  return [end(-LOOP_SPREAD), far(-LOOP_SPREAD), far(LOOP_SPREAD), end(LOOP_SPREAD)];
};

const isWithinReach = (a: Box, b: Box): boolean => {
  const x = Math.max(a.x - b.x - b.width, b.x - a.x - a.width, 0);
  const y = Math.max(a.y - b.y - b.height, b.y - a.y - a.height, 0);
  return x * x + y * y <= LOOP_REACH * LOOP_REACH;
};

/** Places around `node` for a room: each side, level with the node's middle and then with either end of the side. */
const besides = (node: Box, { width, height }: Box): readonly Box[] =>
  LOOP_GAPS.flatMap((gap) =>
    [0.5, 0, 1].flatMap((along) => {
      const x = node.x + (node.width - width) * along;
      const y = node.y + (node.height - height) * along;
      return [
        { x: node.x + node.width + gap, y, width, height },
        { x: node.x - gap - width, y, width, height },
        { x, y: node.y + node.height + gap, width, height },
        { x, y: node.y - gap - height, width, height },
      ];
    }),
  );

/** What a loop of the node at `from` must not cover when it is moved. */
const obstaclesFor = (layout: GraphLayout, input: GraphInput, from: number, self: number): readonly Box[] => {
  const own = chainOf(input.groups, input.nodes[from]?.group);
  return [
    ...layout.nodes,
    ...layout.groups.flatMap((box, index) => (own.includes(index) ? [{ ...box, height: input.groups[index]?.titleHeight ?? 0 }] : [box])),
    ...layout.edges.flatMap(({ label }, index) => (index === self || label === undefined ? [] : [label])),
  ];
};

const bringNear = (layout: GraphLayout, input: GraphInput, index: number): GraphLayout => {
  const edge = input.edges[index];
  const drawn = layout.edges[index];
  const node = layout.nodes[edge?.from ?? -1];
  if (edge === undefined || edge.from !== edge.to || node === undefined || drawn?.label === undefined) return layout;

  const room = drawn.label;
  const obstacles = obstaclesFor(layout, input, edge.from, index);
  const free = isWithinReach(node, room) ? undefined : besides(node, room).find((box) => !obstacles.some((obstacle) => overlaps(box, obstacle)));
  const label = free ?? room;
  return { ...layout, edges: layout.edges.map((line, at) => (at === index ? { points: loopThrough(node, label), label } : line)) };
};

// dagre's own points for a self loop do not start or end on its node, and its room can be far off.
export const loopSelfEdges = (layout: GraphLayout, input: GraphInput): GraphLayout => {
  const looped = input.edges.reduce((current, _, index) => bringNear(current, input, index), layout);
  // Rooms of unlabelled loops held their place until every loop was set.
  return { ...looped, edges: looped.edges.map((line, index) => (input.edges[index]?.label === undefined ? { points: line.points } : line)) };
};
