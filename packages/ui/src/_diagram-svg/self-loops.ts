import { centreOf, clampInto, EPSILON } from './geometry';
import type { Box, GraphInput, GraphLayout, Point } from './graph-layout';

type Line = GraphLayout['edges'][number];
type Edge = GraphInput['edges'][number];
type Size = { readonly width: number; readonly height: number };

/** The size of a self loop without a label. */
const BARE_LOOP = { width: 24, height: 24 };
/** Between a node and its loops; the lines to and from the loops run here. */
const LOOP_GAP = 12;
/** Between two loops of one node. */
const STACK_GAP = 8;
/** Kept free around a node's loops, so other edges can pass them on their way to the node. */
const LANE = 8;
/** Half the distance between the two ends of a self loop, on its node and at its far side. */
const END_SPREAD = 4;
const FAR_SPREAD = 8;

type Loop = { readonly index: number; readonly edge: Edge; readonly size: Size };

const loopsOf = ({ edges }: GraphInput, node: number): readonly Loop[] =>
  edges.flatMap((edge, index) => (edge.from === node && edge.to === node ? [{ index, edge, size: edge.label ?? BARE_LOOP }] : []));

const stackHeight = (loops: readonly Loop[]): number => loops.reduce((sum, { size }) => sum + size.height, STACK_GAP * Math.max(loops.length - 1, 0));

/** A node with self loops takes the room of itself and, to its right, all of them. */
const footprintOf = <T extends Size>(node: T, loops: readonly Loop[]): T => {
  if (loops.length === 0) return node;

  const widest = Math.max(...loops.map(({ size }) => size.width));
  return { ...node, width: node.width + LOOP_GAP + widest + LANE, height: Math.max(node.height, stackHeight(loops)) + 2 * LANE };
};

/** The node's own box: at the left of its footprint, halfway down. */
const nodeIn = (room: Box, { width, height }: Size): Box => ({ x: room.x, y: room.y + (room.height - height) / 2, width, height });

// Loops are stacked in order, and so are their ends on the node, so no two lines cross.
const loopsBeside = (node: Box, room: Box, loops: readonly Loop[]): readonly (readonly [number, Line])[] => {
  const x = node.x + node.width + LOOP_GAP;
  const share = node.height / loops.length;
  const spread = Math.min(END_SPREAD, share / 4);
  const top = room.y + (room.height - stackHeight(loops)) / 2;

  return loops.map(({ index, edge, size }, at) => {
    const label = { x, y: top + stackHeight(loops.slice(0, at)) + (at === 0 ? 0 : STACK_GAP), ...size };
    const centre = centreOf(label);
    const port = node.y + share * (at + 0.5);
    const far = Math.min(FAR_SPREAD, size.height / 4);
    const points = [
      { x: node.x + node.width, y: port - spread },
      { x, y: centre.y - far },
      { x: centre.x, y: centre.y - far },
      { x: centre.x, y: centre.y + far },
      { x, y: centre.y + far },
      { x: node.x + node.width, y: port + spread },
    ];
    return [index, edge.label === undefined ? { points } : { points, label }] as const;
  });
};

/**
 * The way from a point where a line meets a footprint on to the node in it, listed from the node outwards.
 * It keeps to the lane and the borders, so it passes no loop.
 */
const wayIn = (at: Point, node: Box, room: Box): readonly Point[] => {
  const right = node.x + node.width;
  const enter = right - node.width / 4;
  const above = at.y < room.y + room.height / 2;
  const side = above ? node.y : node.y + node.height;

  // With fractional sizes a point on a border can be a rounding step off it.
  if (at.x >= room.x + room.width - EPSILON) {
    const lane = above ? room.y : room.y + room.height;
    return [{ x: enter, y: side }, { x: enter, y: lane }, { x: room.x + room.width, y: lane }, at];
  }
  if (at.x > right + EPSILON) return [{ x: enter, y: side }, { x: enter, y: at.y }, at];

  const onNode = clampInto(at, node);
  return Math.abs(onNode.x - at.x) <= EPSILON && Math.abs(onNode.y - at.y) <= EPSILON ? [onNode] : [onNode, at];
};

type Ends = { readonly node: Box; readonly room: Box } | undefined;

/** Carries a line that stops at a footprint on to its node. */
const reachNodes = ({ points, label }: Line, from: Ends, to: Ends): Line => {
  const [first] = points;
  const last = points.at(-1);
  if (first === undefined || last === undefined) return { points, label };

  const head = from === undefined ? [first] : wayIn(first, from.node, from.room);
  const tail = to === undefined ? [last] : wayIn(last, to.node, to.room).toReversed();
  const joined = [...head, ...points.slice(1, -1), ...tail];
  return label === undefined ? { points: joined } : { points: joined, label };
};

/**
 * Self loops are not dagre's to lay out: its points for them miss the node, and it can put them far away.
 * `reserved` is the graph without them and with each looped node grown to hold them; `carve` turns its layout into the input's.
 */
export const reserveLoops = (input: GraphInput) => {
  const loops = input.nodes.map((_, node) => loopsOf(input, node));
  const others = input.edges.flatMap((edge, index) => (edge.from === edge.to ? [] : [{ edge, index }]));
  const reserved: GraphInput = { ...input, nodes: input.nodes.map((node, index) => footprintOf(node, loops[index] ?? [])), edges: others.map(({ edge }) => edge) };

  const carve = (layout: GraphLayout): GraphLayout => {
    const ends = layout.nodes.map((room, index): Ends => {
      const node = input.nodes[index];
      return node === undefined || loops[index]?.length === 0 ? undefined : { node: nodeIn(room, node), room };
    });
    const nodes = layout.nodes.map((room, index) => ends[index]?.node ?? room);
    const drawn = new Map<number, Line>([
      ...others.flatMap(({ edge, index }, at) => {
        const line = layout.edges[at];
        return line === undefined ? [] : [[index, reachNodes(line, ends[edge.from], ends[edge.to])] as const];
      }),
      ...ends.flatMap((end, index) => (end === undefined ? [] : loopsBeside(end.node, end.room, loops[index] ?? []))),
    ]);

    return { ...layout, nodes, edges: input.edges.map((_, index) => drawn.get(index) ?? { points: [] }) };
  };

  return { reserved, carve };
};
