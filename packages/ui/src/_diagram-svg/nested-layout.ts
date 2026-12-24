import dagre from '@dagrejs/dagre';
import { addEdge, boxOf, createGraph, groupKey, lineOf, nodeKey, TITLE_GAP } from './dagre-graph';
import { boundsOf, boxesOfLine, chainOf, clampInto, moveBy } from './geometry';
import type { Box, GraphInput, GraphLayout, Point } from './graph-layout';

/** Kept between a group's border and its members. */
const PADDING = 16;

type Line = GraphLayout['edges'][number];
/** What one level holds, each with its index in the input. */
type Part = {
  readonly nodes: readonly (readonly [number, Box])[];
  readonly groups: readonly (readonly [number, Box])[];
  readonly edges: readonly (readonly [number, Line])[];
};
/** A part that starts at 0, and its size. */
type Level = Part & { readonly width: number; readonly height: number };

const moveLine = ({ points, label }: Line, by: Point): Line => {
  const moved = points.map((point) => moveBy(point, by));
  return label === undefined ? { points: moved } : { points: moved, label: moveBy(label, by) };
};

const movePart = ({ nodes, groups, edges }: Part, by: Point): Part => ({
  nodes: nodes.map(([index, box]) => [index, moveBy(box, by)]),
  groups: groups.map(([index, box]) => [index, moveBy(box, by)]),
  edges: edges.map(([index, line]) => [index, moveLine(line, by)]),
});

const startAtZero = (part: Part): Level => {
  const { x, y, width, height } = boundsOf([...part.nodes.map(([, box]) => box), ...part.groups.map(([, box]) => box), ...part.edges.flatMap(([, line]) => boxesOfLine(line))]);
  return { ...movePart(part, { x: -x, y: -y }), width, height };
};

/** What stands for a node among the members of `level`: itself, the child group holding it, or nothing when it is outside. */
const standInFor = ({ nodes, groups }: GraphInput, level: number | undefined, node: number): string | undefined => {
  const group = nodes[node]?.group;
  if (group === level) return nodeKey(node);

  const child = chainOf(groups, group).find((index) => groups[index]?.parent === level);
  return child === undefined ? undefined : groupKey(child);
};

/** An edge belongs to the level where its ends first stand apart; a self loop to its node's own. */
const edgesAt = (input: GraphInput, level: number | undefined) =>
  input.edges.flatMap((edge, index) => {
    const from = standInFor(input, level, edge.from);
    const to = standInFor(input, level, edge.to);
    if (from === undefined || to === undefined) return [];
    if (from === to && !(edge.from === edge.to && from === nodeKey(edge.from))) return [];
    return [{ edge, index, from, to }];
  });

/** Carries a line that stops at a child group on to the node inside it. */
const reach = (line: Line, from: Box | undefined, to: Box | undefined): Line => {
  const [first] = line.points;
  const last = line.points.at(-1);
  const head = from === undefined || first === undefined ? [] : [clampInto(first, from)];
  const tail = to === undefined || last === undefined ? [] : [clampInto(last, to)];
  return { ...line, points: [...head, ...line.points, ...tail] };
};

/** Lays out one group, or the whole graph when `level` is `undefined`: child groups first, then each as a single box. */
const layoutLevel = (input: GraphInput, level: number | undefined): Level => {
  const nodes = input.nodes.flatMap((node, index) => (node.group === level ? [{ index, node }] : []));
  const children = input.groups.flatMap((group, index) => {
    if (group.parent !== level) return [];
    const inside = layoutLevel(input, index);
    const width = Math.max(inside.width + 2 * PADDING, group.titleWidth);
    return [{ index, inside, size: { width, height: group.titleHeight + TITLE_GAP + inside.height + PADDING }, top: group.titleHeight + TITLE_GAP }];
  });
  const edges = edgesAt(input, level);

  const graph = createGraph(input.direction, false);
  for (const { index, node } of nodes) graph.setNode(nodeKey(index), { width: node.width, height: node.height });
  for (const { index, size } of children) graph.setNode(groupKey(index), { ...size });
  for (const { edge, index, from, to } of edges) addEdge(graph, edge, index, from, to);
  dagre.layout(graph);

  const boxes = children.map(({ index, inside, size, top }) => {
    const box = boxOf(graph, groupKey(index), size);
    return { index, box, inside: movePart(inside, { x: box.x + (box.width - inside.width) / 2, y: box.y + top }) };
  });
  const placed: readonly (readonly [number, Box])[] = [...nodes.map(({ index, node }) => [index, boxOf(graph, nodeKey(index), node)] as const), ...boxes.flatMap(({ inside }) => inside.nodes)];
  const nodeBoxes = new Map(placed);
  const lines = edges.map(({ edge, index, from, to }) => {
    const line = lineOf(graph, edge, index, from, to);
    const start = from === nodeKey(edge.from) ? undefined : nodeBoxes.get(edge.from);
    const end = to === nodeKey(edge.to) ? undefined : nodeBoxes.get(edge.to);
    return [index, reach(line, start, end)] as const;
  });

  return startAtZero({
    nodes: placed,
    groups: boxes.flatMap(({ index, box, inside }) => [[index, box] as const, ...inside.groups]),
    edges: [...lines, ...boxes.flatMap(({ inside }) => inside.edges)],
  });
};

const inOrder = <T>(entries: readonly (readonly [number, T])[], count: number): readonly T[] => {
  const byIndex = new Map(entries);
  return Array.from({ length: count }, (_, index) => {
    const value = byIndex.get(index);
    if (value === undefined) throw new Error(`nothing was placed at ${index}`);
    return value;
  });
};

/** A layout in which groups hold their members and stay apart by construction, at the cost of straighter lines through them. */
export const nestedLayout = (input: GraphInput): GraphLayout => {
  const { nodes, groups, edges } = layoutLevel(input, undefined);
  return { width: 0, height: 0, nodes: inOrder(nodes, input.nodes.length), groups: inOrder(groups, input.groups.length), edges: inOrder(edges, input.edges.length) };
};
