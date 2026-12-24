import dagre from '@dagrejs/dagre';
import { addEdge, boxOf, createGraph, type DagreGraph, groupKey, lineOf, nodeKey, TITLE_GAP } from './dagre-graph';
import { centreOf } from './geometry';
import type { Box, GraphInput, GraphLayout, Point } from './graph-layout';

const buildGraph = ({ direction, nodes, groups, edges }: GraphInput): DagreGraph => {
  const graph = createGraph(direction, true);
  for (const index of groups.keys()) graph.setNode(groupKey(index), { width: 0, height: 0 });
  for (const [index, { parent }] of groups.entries()) {
    if (parent !== undefined) graph.setParent(groupKey(index), groupKey(parent));
  }
  for (const [index, { width, height, group }] of nodes.entries()) {
    graph.setNode(nodeKey(index), { width, height });
    if (group !== undefined) graph.setParent(nodeKey(index), groupKey(group));
  }
  for (const [index, edge] of edges.entries()) addEdge(graph, edge, index, nodeKey(edge.from), nodeKey(edge.to));
  return graph;
};

// dagre's compound layout throws on some valid graphs; only its own call is caught.
const tryLayout = (graph: DagreGraph): boolean => {
  try {
    dagre.layout(graph);
    return true;
  } catch {
    return false;
  }
};

const readGraph = (graph: DagreGraph, { nodes, groups, edges }: GraphInput): GraphLayout => ({
  width: 0,
  height: 0,
  nodes: nodes.map((size, index) => boxOf(graph, nodeKey(index), size)),
  groups: groups.map((_, index) => boxOf(graph, groupKey(index))),
  edges: edges.map((edge, index) => lineOf(graph, edge, index, nodeKey(edge.from), nodeKey(edge.to))),
});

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

/** dagre's compound layout with room opened for titles, or `undefined` when dagre throws. It is not always sound. */
export const compoundLayout = (input: GraphInput): GraphLayout | undefined => {
  const graph = buildGraph(input);
  if (!tryLayout(graph)) return undefined;

  return input.groups.reduce((layout, _, index) => fitTitle(layout, input, index), readGraph(graph, input));
};
