import dagre, { type EdgeLabel, type GraphLabel, type NodeLabel } from '@dagrejs/dagre';
import { centreOf } from './geometry';
import type { Box, GraphInput, GraphLayout, Point } from './graph-layout';

type Edge = GraphInput['edges'][number];
type Size = { readonly width: number; readonly height: number };

/** Kept between a group's title and what is under it. */
export const TITLE_GAP = 4;
/** Room a self loop takes when it has no label. */
const LOOP_ROOM = { width: 24, height: 24 };

// Keys come from positions, so nothing a bot wrote is ever a key.
export const nodeKey = (index: number): string => `n${index}`;
export const groupKey = (index: number): string => `g${index}`;

/** The box dagre places for an edge: its label, or for a self loop the room the line is then drawn through. */
const roomOf = ({ from, to, label }: Edge): Size | undefined => (from === to ? (label ?? LOOP_ROOM) : label);

export const createGraph = (direction: GraphInput['direction'], compound: boolean) => {
  const graph = new dagre.graphlib.Graph<GraphLabel, NodeLabel, EdgeLabel>({ compound, multigraph: true });
  graph.setGraph({ rankdir: direction === 'down' ? 'TB' : 'LR', nodesep: 32, edgesep: 16, ranksep: 48 });
  return graph;
};

export type DagreGraph = ReturnType<typeof createGraph>;

export const addEdge = (graph: DagreGraph, edge: Edge, index: number, from: string, to: string): void => {
  const room = roomOf(edge);
  graph.setEdge(from, to, room === undefined ? {} : { width: room.width, height: room.height, labelpos: 'c' }, `e${index}`);
};

/** dagre places boxes by their centres. */
export const boxOf = (graph: DagreGraph, key: string, size?: Size): Box => {
  const { x = 0, y = 0, width, height } = graph.node(key);
  const { width: wide, height: high } = size ?? { width, height };
  return { x: x - wide / 2, y: y - high / 2, width: wide, height: high };
};

// Squared, with no Math.hypot: engines may round that differently, and the server and the browser must agree.
const squaredDistanceTo = (point: Point, from: Point, to: Point): number => {
  const run = { x: to.x - from.x, y: to.y - from.y };
  const length = run.x * run.x + run.y * run.y;
  const along = length === 0 ? 0 : Math.min(Math.max(((point.x - from.x) * run.x + (point.y - from.y) * run.y) / length, 0), 1);
  const off = { x: point.x - from.x - along * run.x, y: point.y - from.y - along * run.y };
  return off.x * off.x + off.y * off.y;
};

// dagre can set a label beside its line. A point of its own at the label's centre also moves with the label later.
const throughLabel = (points: readonly Point[], label: Box): readonly Point[] => {
  const centre = centreOf(label);
  if (points.some((point) => point.x === centre.x && point.y === centre.y)) return points;

  const distances = points.slice(1).map((to, at) => squaredDistanceTo(centre, points[at] ?? to, to));
  const after = distances.indexOf(Math.min(...distances)) + 1;
  return [...points.slice(0, after), centre, ...points.slice(after)];
};

export const lineOf = (graph: DagreGraph, edge: Edge, index: number, from: string, to: string): GraphLayout['edges'][number] => {
  const drawn = graph.edge(from, to, `e${index}`);
  const points = (drawn.points ?? []).map(({ x, y }) => ({ x, y }));
  const room = roomOf(edge);
  if (room === undefined) return { points };

  const { x = 0, y = 0 } = drawn;
  const label = { x: x - room.width / 2, y: y - room.height / 2, width: room.width, height: room.height };
  return { points: throughLabel(points, label), label };
};
