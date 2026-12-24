import dagre, { type EdgeLabel, type GraphLabel, type NodeLabel } from '@dagrejs/dagre';

export type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
export type Point = { readonly x: number; readonly y: number };
export type GraphInput = {
  readonly direction: 'down' | 'right';
  readonly nodes: readonly { readonly width: number; readonly height: number; readonly group?: number | undefined }[];
  readonly groups: readonly { readonly titleWidth: number; readonly titleHeight: number; readonly parent?: number | undefined }[];
  readonly edges: readonly { readonly from: number; readonly to: number; readonly label?: { readonly width: number; readonly height: number } | undefined }[];
};
export type GraphLayout = {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly Box[];
  readonly groups: readonly Box[];
  readonly edges: readonly { readonly points: readonly Point[]; readonly label?: Box | undefined }[];
};

/** Kept between a group's title and what is under it. */
const TITLE_GAP = 4;
/** Room a self loop takes when it has no label. */
const LOOP_ROOM = { width: 24, height: 24 };
/** Half the distance between the two ends of a self loop. */
const LOOP_SPREAD = 8;

// Keys come from positions, so nothing a bot wrote is ever a key.
const nodeKey = (index: number): string => `n${index}`;
const groupKey = (index: number): string => `g${index}`;

const topLeft = ({ x = 0, y = 0 }: { readonly x?: number; readonly y?: number }, { width, height }: { readonly width: number; readonly height: number }): Box => ({
  x: x - width / 2,
  y: y - height / 2,
  width,
  height,
});

const centreOf = ({ x, y, width, height }: Box): Point => ({ x: x + width / 2, y: y + height / 2 });

const distanceTo = (point: Point, from: Point, to: Point): number => {
  const run = { x: to.x - from.x, y: to.y - from.y };
  const length = run.x ** 2 + run.y ** 2;
  const along = length === 0 ? 0 : Math.min(Math.max(((point.x - from.x) * run.x + (point.y - from.y) * run.y) / length, 0), 1);
  return Math.hypot(point.x - from.x - along * run.x, point.y - from.y - along * run.y);
};

// dagre can set a label beside its line. A point of its own at the label's centre also moves with the label later.
const throughLabel = (points: readonly Point[], label: Box): readonly Point[] => {
  const centre = centreOf(label);
  if (points.some((point) => point.x === centre.x && point.y === centre.y)) return points;

  const distances = points.slice(1).map((to, at) => distanceTo(centre, points[at] ?? to, to));
  const after = distances.indexOf(Math.min(...distances)) + 1;
  return [...points.slice(0, after), centre, ...points.slice(after)];
};

/** The box dagre places for an edge: its label, or for a self loop the room the line is then drawn through. */
const roomOf = ({ from, to, label }: GraphInput['edges'][number]) => (from === to ? (label ?? LOOP_ROOM) : label);

/** dagre's own layout, with boxes turned from centres to top-left corners. */
const runDagre = ({ direction, nodes, groups, edges }: GraphInput): GraphLayout => {
  const graph = new dagre.graphlib.Graph<GraphLabel, NodeLabel, EdgeLabel>({ compound: true, multigraph: true });
  graph.setGraph({ rankdir: direction === 'down' ? 'TB' : 'LR', nodesep: 32, edgesep: 16, ranksep: 48 });
  for (const index of groups.keys()) graph.setNode(groupKey(index), { width: 0, height: 0 });
  for (const [index, { parent }] of groups.entries()) {
    if (parent !== undefined) graph.setParent(groupKey(index), groupKey(parent));
  }
  for (const [index, { width, height, group }] of nodes.entries()) {
    graph.setNode(nodeKey(index), { width, height });
    if (group !== undefined) graph.setParent(nodeKey(index), groupKey(group));
  }
  for (const [index, edge] of edges.entries()) {
    const room = roomOf(edge);
    const size = room === undefined ? {} : { width: room.width, height: room.height, labelpos: 'c' as const };
    graph.setEdge(nodeKey(edge.from), nodeKey(edge.to), size, `e${index}`);
  }
  dagre.layout(graph);

  return {
    width: 0,
    height: 0,
    nodes: nodes.map((size, index) => topLeft(graph.node(nodeKey(index)), size)),
    groups: groups.map((_, index) => {
      const { x, y, width, height } = graph.node(groupKey(index));
      return topLeft({ x, y }, { width, height });
    }),
    edges: edges.map((edge, index) => {
      const drawn = graph.edge(nodeKey(edge.from), nodeKey(edge.to), `e${index}`);
      const points = (drawn.points ?? []).map(({ x, y }) => ({ x, y }));
      const room = roomOf(edge);
      if (room === undefined) return { points };

      const box = topLeft(drawn, room);
      return { points: throughLabel(points, box), label: box };
    }),
  };
};

/** Room opened across the whole canvas: what starts at `cut` or later along `axis` moves by `amount`. */
type Strip = { readonly axis: 'x' | 'y'; readonly cut: number; readonly amount: number };

const offsetAt = ({ cut, amount }: Strip, start: number): number => (start >= cut ? amount : 0);

const moved = <T extends Point>(item: T, { axis }: Strip, offset: number): T => ({ ...item, [axis]: item[axis] + offset });

/** Nodes keep their size. */
const shiftBox = (box: Box, strip: Strip): Box => moved(box, strip, offsetAt(strip, box[strip.axis]));

/** A label moves as its centre does, so it stays on its line. */
const shiftLabel = (box: Box, strip: Strip): Box => moved(box, strip, offsetAt(strip, centreOf(box)[strip.axis]));

/** Groups stretch over the room opened inside them. */
const stretchBox = (box: Box, strip: Strip): Box => {
  const size = strip.axis === 'x' ? 'width' : 'height';
  const start = box[strip.axis];
  const growth = (start + box[size] > strip.cut ? strip.amount : 0) - offsetAt(strip, start);
  return { ...shiftBox(box, strip), [size]: box[size] + growth };
};

const openStrip = (layout: GraphLayout, edges: GraphInput['edges'], strip: Strip): GraphLayout => ({
  ...layout,
  nodes: layout.nodes.map((box) => shiftBox(box, strip)),
  groups: layout.groups.map((box) => stretchBox(box, strip)),
  edges: layout.edges.map(({ points, label }, index) => {
    const from = layout.nodes[edges[index]?.from ?? -1];
    const to = layout.nodes[edges[index]?.to ?? -1];
    // The ends follow their nodes, which may stay put while the rest of the line moves.
    const startOf = (point: Point, at: number): number => {
      if (at === 0 && from !== undefined) return from[strip.axis];
      if (at === points.length - 1 && to !== undefined) return to[strip.axis];
      return point[strip.axis];
    };
    const shifted = points.map((point, at) => moved(point, strip, offsetAt(strip, startOf(point, at))));
    return label === undefined ? { points: shifted } : { points: shifted, label: shiftLabel(label, strip) };
  }),
});

const membersOf = (layout: GraphLayout, input: GraphInput, group: number): readonly Box[] => [
  ...layout.nodes.filter((_, index) => input.nodes[index]?.group === group),
  ...layout.groups.filter((_, index) => input.groups[index]?.parent === group),
];

// dagre knows nothing of titles, so the room for them is opened afterwards.
const fitTitle = (layout: GraphLayout, input: GraphInput, index: number): GraphLayout => {
  const box = layout.groups[index];
  const group = input.groups[index];
  if (box === undefined || group === undefined) return layout;

  const top = Math.min(...membersOf(layout, input, index).map((member) => member.y));
  const short = box.y + group.titleHeight + TITLE_GAP - top;
  const lowered = short > 0 ? openStrip(layout, input.edges, { axis: 'y', cut: top, amount: short }) : layout;

  const narrow = group.titleWidth - box.width;
  if (narrow <= 0) return lowered;
  const right = Math.max(...membersOf(lowered, input, index).map((member) => member.x + member.width));
  // Between the last member and the border, so only the border moves.
  return openStrip(lowered, input.edges, { axis: 'x', cut: (right + box.x + box.width) / 2, amount: narrow });
};

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

/** From the side of `node` that faces `room`, through `room`, and back. */
const loopThrough = (node: Box, room: Box): readonly Point[] => {
  const centre = centreOf(room);
  const side = { x: clamp(centre.x, node.x, node.x + node.width), y: clamp(centre.y, node.y, node.y + node.height) };
  const sideways = Math.abs(centre.x - side.x) >= Math.abs(centre.y - side.y);
  const axis = sideways ? 'y' : 'x';
  const size = sideways ? node.height : node.width;
  const end = (spread: number): Point => ({ ...side, [axis]: clamp(side[axis] + spread, node[axis], node[axis] + size) });
  const far = (spread: number): Point => ({ ...centre, [axis]: centre[axis] + spread });

  return [end(-LOOP_SPREAD), far(-LOOP_SPREAD), far(LOOP_SPREAD), end(LOOP_SPREAD)];
};

// dagre's own points for a self loop do not start or end on its node.
const loopSelfEdges = (layout: GraphLayout, { edges }: GraphInput): GraphLayout => ({
  ...layout,
  edges: layout.edges.map((drawn, index) => {
    const edge = edges[index];
    const node = layout.nodes[edge?.from ?? -1];
    if (edge === undefined || edge.from !== edge.to || node === undefined || drawn.label === undefined) return drawn;

    const points = loopThrough(node, drawn.label);
    return edge.label === undefined ? { points } : { points, label: drawn.label };
  }),
});

/** Moves everything so it starts at 0, and measures it: dagre can leave edges outside its own size. */
const fitCanvas = ({ nodes, groups, edges }: GraphLayout): GraphLayout => {
  const boxes = [...nodes, ...groups, ...edges.flatMap(({ points, label }) => [...points.map((point) => ({ ...point, width: 0, height: 0 })), ...(label === undefined ? [] : [label])])];
  if (boxes.length === 0) return { width: 0, height: 0, nodes, groups, edges };

  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const place = <T extends Point>(item: T): T => ({ ...item, x: item.x - left, y: item.y - top });

  return {
    width: Math.max(...boxes.map((box) => box.x + box.width)) - left,
    height: Math.max(...boxes.map((box) => box.y + box.height)) - top,
    nodes: nodes.map(place),
    groups: groups.map(place),
    edges: edges.map(({ points, label }) => (label === undefined ? { points: points.map(place) } : { points: points.map(place), label: place(label) })),
  };
};

/** Places boxes and lines; indices in the result match the input. Groups must not be empty, and edges join nodes only. */
export const layoutGraph = (input: GraphInput): GraphLayout =>
  fitCanvas(
    loopSelfEdges(
      input.groups.reduce((layout, _, index) => fitTitle(layout, input, index), runDagre(input)),
      input,
    ),
  );
