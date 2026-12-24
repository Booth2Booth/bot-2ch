import { layoutGraph, type Box, type GraphLayout, type Point } from '../_diagram-svg/graph-layout';
import { wrapLabel, type TextBlock } from '../_diagram-svg/wrap-label';
import type { ChartFrameProps } from '../chart-frame';

export const SHAPES = ['box', 'round', 'decision', 'database', 'queue', 'person', 'external'] as const;

export type DiagramShape = (typeof SHAPES)[number];
export type DiagramArrow = 'end' | 'both' | 'none';

type DiagramNode = { readonly id: string; readonly label: string; readonly shape?: DiagramShape | undefined; readonly group?: string | undefined };
type DiagramGroup = { readonly id: string; readonly label: string; readonly parent?: string | undefined };
type DiagramEdge = { readonly from: string; readonly to: string; readonly label?: string | undefined; readonly line?: 'solid' | 'dashed' | undefined; readonly arrow?: DiagramArrow | undefined };

export type DiagramChartProps = {
  readonly title: string;
  readonly direction?: 'down' | 'right' | undefined;
  readonly nodes: readonly DiagramNode[];
  readonly groups?: readonly DiagramGroup[] | undefined;
  readonly edges: readonly DiagramEdge[];
};

/** Room around a label: inside a plain box, and inside the frame a group draws around its title. */
export const PADDING = { x: 12, y: 8 } as const;
/** The radius of the end of a cylinder: a database stands on it, a queue lies on it. */
export const CAP = 8;
/** The height of the figure above a person's name. */
export const FIGURE = 20;
const MIN_WIDTH = 48;
/** A diamond is twice as wide as its text, so its text wraps sooner. */
const DECISION_TEXT_WIDTH = 144;

/** A node's box and where its wrapped label sits in it: `textX` is the middle of the lines. */
export type NodeSize = { readonly width: number; readonly height: number; readonly block: TextBlock; readonly textX: number; readonly textTop: number };

const boxSize = (block: TextBlock): NodeSize => {
  const width = Math.max(MIN_WIDTH, block.width + PADDING.x * 2);
  return { width, height: block.height + PADDING.y * 2, block, textX: width / 2, textTop: PADDING.y };
};

const SIZE_OF_SHAPE: Readonly<Record<DiagramShape, (label: string) => NodeSize>> = {
  box: (label) => boxSize(wrapLabel(label)),
  external: (label) => boxSize(wrapLabel(label)),
  round: (label) => {
    const block = wrapLabel(label);
    const height = block.height + PADDING.y * 2;
    const width = Math.max(MIN_WIDTH, block.width + height);
    return { width, height, block, textX: width / 2, textTop: PADDING.y };
  },
  decision: (label) => {
    const block = wrapLabel(label, DECISION_TEXT_WIDTH);
    const width = Math.max(MIN_WIDTH, (block.width + PADDING.y) * 2);
    const height = (block.height + PADDING.y) * 2;
    return { width, height, block, textX: width / 2, textTop: (height - block.height) / 2 };
  },
  database: (label) => {
    const size = boxSize(wrapLabel(label));
    const textTop = CAP * 2 + 2;
    return { ...size, height: textTop + size.block.height + CAP + 2, textTop };
  },
  queue: (label) => {
    const block = wrapLabel(label);
    const width = Math.max(MIN_WIDTH, block.width + CAP * 3 + PADDING.x * 2);
    return { width, height: block.height + PADDING.y * 2, block, textX: (width - CAP * 2) / 2, textTop: PADDING.y };
  },
  person: (label) => {
    const size = boxSize(wrapLabel(label));
    const textTop = FIGURE + PADDING.y / 2;
    return { ...size, height: textTop + size.block.height + PADDING.y, textTop };
  },
};

export const nodeSize = (shape: DiagramShape, label: string): NodeSize => SIZE_OF_SHAPE[shape](label);

/** Ids are whatever a bot wrote, so they are looked up in a Map and never used as object keys. */
const indexByID = (items: readonly { readonly id: string }[]): ReadonlyMap<string, number> => new Map(items.map(({ id }, index) => [id, index]));

const ARROW_NOTE: Readonly<Record<DiagramArrow, string>> = { end: '', both: '（双方向）', none: '（向きなし）' };

export const diagramTable = ({ nodes, groups = [], edges }: DiagramChartProps): ChartFrameProps['table'] => {
  const groupLabels = new Map(groups.map(({ id, label }) => [id, label]));
  const names = new Map(
    nodes.map(({ id, label, group }) => {
      const groupLabel = group === undefined ? undefined : groupLabels.get(group);
      return [id, groupLabel === undefined ? label : `${label}（${groupLabel}）`];
    }),
  );
  const nameOf = (id: string): string => names.get(id) ?? id;
  const connected = new Set(edges.flatMap(({ from, to }) => [from, to]));
  return {
    columns: ['元', '説明', '先'],
    rows: [
      ...edges.map(({ from, to, label = '', arrow = 'end' }) => [nameOf(from), `${label}${ARROW_NOTE[arrow]}`, nameOf(to)]),
      ...nodes.filter(({ id }) => !connected.has(id)).map(({ id }) => [nameOf(id), '', '']),
    ],
  };
};

/** The layout ends a line on a node's bounding box, which a diamond touches only at its corners. */
const onDiamond = (point: Point, { x, y, width, height }: Box): Point => {
  const [centerX, centerY] = [x + width / 2, y + height / 2];
  const reach = Math.abs(point.x - centerX) / (width / 2) + Math.abs(point.y - centerY) / (height / 2);
  if (reach === 0) return point;
  return { x: centerX + (point.x - centerX) / reach, y: centerY + (point.y - centerY) / reach };
};

type EndNode = { readonly shape: DiagramShape; readonly box: Box };

const toOutline = (point: Point, node: EndNode | undefined): Point => (node?.shape === 'decision' ? onDiamond(point, node.box) : point);

const clipEnds = (points: readonly Point[], from: EndNode | undefined, to: EndNode | undefined): readonly Point[] =>
  points.map((point, index) => {
    if (index === 0) return toOutline(point, from);
    return index === points.length - 1 ? toOutline(point, to) : point;
  });

export type DiagramModel = {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly (NodeSize & { readonly shape: DiagramShape; readonly box: Box })[];
  readonly groups: readonly { readonly box: Box; readonly block: TextBlock }[];
  readonly edges: readonly {
    readonly points: readonly Point[];
    readonly line: 'solid' | 'dashed';
    readonly arrow: DiagramArrow;
    readonly label?: { readonly box: Box; readonly block: TextBlock } | undefined;
  }[];
};

type LabelSize = { readonly width: number; readonly height: number };

/** The layout runs the far side of a loop down the middle of its label, so a loop asks for twice the width and is written in the right half. */
const labelRoom = ({ width, height }: TextBlock, loop: boolean): LabelSize => {
  const room = { width: width + PADDING.y, height: height + 4 };
  return loop ? { ...room, width: room.width * 2 } : room;
};

const writtenIn = (box: Box, loop: boolean): Box => (loop ? { ...box, x: box.x + box.width / 2, width: box.width / 2 } : box);

const NO_BOX: Box = { x: 0, y: 0, width: 0, height: 0 };

/** Everything the drawing needs: each label wrapped once, then sized, placed and drawn from that same block. */
export const diagramModel = ({ direction = 'down', nodes, groups = [], edges }: DiagramChartProps): DiagramModel => {
  const nodeIndex = indexByID(nodes);
  const groupIndex = indexByID(groups);
  const atGroup = (id: string | undefined): number | undefined => (id === undefined ? undefined : groupIndex.get(id));
  const sized = nodes.map(({ label, shape = 'box', group }) => ({ ...nodeSize(shape, label), shape, group: atGroup(group) }));
  const titled = groups.map(({ label, parent }) => ({ block: wrapLabel(label), parent: atGroup(parent) }));
  // parseUISpec refuses a line to a node that does not exist, so none is dropped from a stored post.
  const joined = edges.flatMap(({ from, to, label, line = 'solid', arrow = 'end' }) => {
    const [source, target] = [nodeIndex.get(from), nodeIndex.get(to)];
    return source === undefined || target === undefined ? [] : [{ from: source, to: target, line, arrow, block: label === undefined ? undefined : wrapLabel(label) }];
  });

  const layout: GraphLayout = layoutGraph({
    direction,
    nodes: sized.map(({ width, height, group }) => ({ width, height, group })),
    groups: titled.map(({ block, parent }) => ({ titleWidth: block.width + PADDING.x * 2, titleHeight: block.height + PADDING.y, parent })),
    edges: joined.map(({ from, to, block }) => ({ from, to, label: block === undefined ? undefined : labelRoom(block, from === to) })),
  });

  const placed = sized.map((node, index) => ({ ...node, box: layout.nodes[index] ?? NO_BOX }));
  return {
    width: layout.width,
    height: layout.height,
    nodes: placed,
    groups: titled.map(({ block }, index) => ({ block, box: layout.groups[index] ?? NO_BOX })),
    edges: joined.map(({ from, to, line, arrow, block }, index) => {
      const route = layout.edges[index];
      const box = route?.label;
      return {
        points: clipEnds(route?.points ?? [], placed[from], placed[to]),
        line,
        arrow,
        label: block === undefined || box === undefined ? undefined : { box: writtenIn(box, from === to), block },
      };
    }),
  };
};
