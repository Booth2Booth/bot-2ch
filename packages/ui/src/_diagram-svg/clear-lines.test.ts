// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { type Box, type GraphInput, type GraphLayout, layoutGraph, type Point } from './graph-layout';

/** The architecture of this app, with the sizes its labels measure: a database stood behind another read as a chain. */
const ARCHITECTURE = {
  nodes: [
    { width: 166.5, height: 48 },
    { width: 166.5, height: 32 },
    { width: 142.5, height: 32, group: 1 },
    { width: 162, height: 48, group: 1 },
    { width: 90, height: 32, group: 1 },
    { width: 48, height: 44, group: 2 },
    { width: 48, height: 44, group: 2 },
    { width: 103.5, height: 32, group: 2 },
    { width: 48, height: 48 },
  ],
  groups: [
    { titleWidth: 106.5, titleHeight: 24 },
    { titleWidth: 182, titleHeight: 24, parent: 0 },
    { titleWidth: 60, titleHeight: 24, parent: 0 },
  ],
  edges: [
    { from: 0, to: 1, label: { width: 41, height: 20 } },
    { from: 8, to: 1, label: { width: 60.5, height: 20 } },
    { from: 1, to: 2 },
    { from: 1, to: 3 },
    { from: 2, to: 4, label: { width: 32, height: 20 } },
    { from: 2, to: 5, label: { width: 56, height: 20 } },
    { from: 2, to: 6, label: { width: 32, height: 20 } },
    { from: 2, to: 7 },
    { from: 4, to: 8, label: { width: 95.5, height: 20 } },
  ],
};

/** The smallest graph seen where a line comes out of an unrelated node and reads as starting there. */
const BEHIND_A_NODE = {
  nodes: [
    { width: 61.5, height: 32 },
    { width: 49.5, height: 32, group: 0 },
    { width: 48, height: 32, group: 1 },
    { width: 70.5, height: 32, group: 0 },
    { width: 54, height: 32, group: 1 },
  ],
  groups: [
    { titleWidth: 52.5, titleHeight: 24 },
    { titleWidth: 61.5, titleHeight: 24 },
  ],
  edges: [
    { from: 0, to: 1 },
    { from: 1, to: 2 },
    { from: 2, to: 3 },
    { from: 1, to: 4 },
  ],
};

/** The catalog's example, whose line ran through the title of its group. */
const EXAMPLE = {
  nodes: [
    { width: 51, height: 48 },
    { width: 83, height: 32, group: 0 },
    { width: 48, height: 44, group: 0 },
  ],
  groups: [{ titleWidth: 106.5, titleHeight: 24 }],
  edges: [
    { from: 0, to: 1, label: { width: 41, height: 20 } },
    { from: 1, to: 2 },
  ],
};

/** Whether the segment goes through the inside of the box, a pixel in from its border. */
const enters = (from: Point, to: Point, box: Box): boolean => {
  const axes = [
    { start: from.x, run: to.x - from.x, low: box.x + 1, high: box.x + box.width - 1 },
    { start: from.y, run: to.y - from.y, low: box.y + 1, high: box.y + box.height - 1 },
  ];
  const [first, last] = axes.reduce<readonly [number, number]>(
    ([enter, leave], { start, run, low, high }) => {
      if (run === 0) return start > low && start < high ? [enter, leave] : [1, 0];
      const a = (low - start) / run;
      const b = (high - start) / run;
      return [Math.max(enter, Math.min(a, b)), Math.min(leave, Math.max(a, b))];
    },
    [0, 1],
  );
  return first < last;
};

const titlesOf = (input: GraphInput, layout: GraphLayout): readonly Box[] =>
  input.groups.map(({ titleWidth, titleHeight }, index) => ({ x: layout.groups[index]?.x ?? 0, y: layout.groups[index]?.y ?? 0, width: titleWidth, height: titleHeight }));

const crossings = (input: GraphInput, layout: GraphLayout): readonly string[] =>
  input.edges.flatMap((edge, i) => {
    const points = layout.edges[i]?.points ?? [];
    const through = (box: Box): boolean => points.slice(1).some((to, at) => enters(points[at] ?? to, to, box));
    return layout.nodes.flatMap((box, node) => (node !== edge.from && node !== edge.to && through(box) ? [`edge ${i} through node ${node}`] : []));
  });

const titlesCrossed = (input: GraphInput, layout: GraphLayout): number =>
  titlesOf(input, layout).filter((box) => layout.edges.some(({ points }) => points.slice(1).some((to, at) => enters(points[at] ?? to, to, box)))).length;

describe.each([
  ['the architecture example', ARCHITECTURE],
  ['the line that comes out of a bystander', BEHIND_A_NODE],
  ['the catalog example', EXAMPLE],
])('the lines of %s', (_name, graph) => {
  it.each(['down', 'right'] as const)('keep out of other nodes, %s', (direction) => {
    const input: GraphInput = { direction, ...graph };
    expect(crossings(input, layoutGraph(input))).toEqual([]);
  });
});

/** Whether an arrow lands on a node where another line sets out. */
const sharesAPort = (input: GraphInput, layout: GraphLayout): boolean =>
  input.edges.some((edge, i) =>
    input.edges.some((other, j) => {
      const end = layout.edges[i]?.points.at(-1);
      const start = layout.edges[j]?.points[0];
      return edge.to === other.from && end !== undefined && start !== undefined && Math.abs(end.x - start.x) + Math.abs(end.y - start.y) < 6;
    }),
  );

describe('a line that was routed again', () => {
  it.each(['down', 'right'] as const)('does not set out from where an arrow lands, %s', (direction) => {
    const input: GraphInput = { direction, ...ARCHITECTURE };
    expect(sharesAPort(input, layoutGraph(input))).toBe(false);
  });
});

/** A line from above into a node boxed by two groups, one inside the other. */
const NESTED = {
  nodes: [
    { width: 51, height: 48 },
    { width: 83, height: 32, group: 1 },
  ],
  groups: [
    { titleWidth: 130, titleHeight: 24 },
    { titleWidth: 100, titleHeight: 24, parent: 0 },
  ],
  edges: [{ from: 0, to: 1 }],
};

/** The same, with a box standing where the group's title would have to go. */
const HEMMED_IN = {
  nodes: [
    { width: 51, height: 48 },
    { width: 83, height: 32, group: 0 },
    { width: 60, height: 32, group: 1 },
  ],
  groups: [
    { titleWidth: 106.5, titleHeight: 24 },
    { titleWidth: 40, titleHeight: 24 },
  ],
  edges: [
    { from: 0, to: 1 },
    { from: 0, to: 2 },
  ],
};

const isStraight = (points: readonly Point[] = []): boolean => points.every(({ x }) => Math.abs(x - (points[0]?.x ?? x)) < 0.5);

describe('a line that only a title is in the way of', () => {
  it.each([
    ['the catalog example', EXAMPLE],
    ['nested groups', NESTED],
  ])('stays straight, and the frame makes room for the title: %s', (_name, graph) => {
    const input: GraphInput = { direction: 'down', ...graph };
    const layout = layoutGraph(input);
    expect(isStraight(layout.edges[0]?.points)).toBe(true);
    expect(titlesCrossed(input, layout)).toBe(0);
  });

  it('keeps every group inside its parent', () => {
    const [outer, inner] = layoutGraph({ direction: 'down', ...NESTED }).groups;
    expect(inner?.x).toBeGreaterThan(outer?.x ?? Number.POSITIVE_INFINITY);
  });

  it('crosses the title rather than hook when there is no room', () => {
    const input: GraphInput = { direction: 'down', ...HEMMED_IN };
    const layout = layoutGraph(input);
    expect(titlesCrossed(input, layout)).toBe(1);
    const points = layout.edges[0]?.points ?? [];
    expect(points.every((point, at) => point.x >= (points[at - 1]?.x ?? point.x) && point.y >= (points[at - 1]?.y ?? point.y))).toBe(true);
  });
});

const turnsBack = (points: readonly Point[]): boolean =>
  points.slice(2).some((to, at) => {
    const [from, mid] = [points[at] ?? to, points[at + 1] ?? to];
    const [first, second] = [
      { x: mid.x - from.x, y: mid.y - from.y },
      { x: to.x - mid.x, y: to.y - mid.y },
    ];
    return Math.abs(first.x * second.y - first.y * second.x) < 1e-6 && first.x * second.x + first.y * second.y < 0;
  });

describe('a labelled line that was routed again', () => {
  it.each(['down', 'right'] as const)('runs through the middle of its label and never back over itself, %s', (direction) => {
    const layout = layoutGraph({ direction, ...ARCHITECTURE });
    const faults = layout.edges.flatMap(({ points, label }, index) => {
      if (label === undefined) return [];
      const [x, y] = [label.x + label.width / 2, label.y + label.height / 2];
      const through = points.slice(1).some((to, at) => enters(points[at] ?? to, to, { x: x - 2, y: y - 2, width: 4, height: 4 }));
      return through && !turnsBack(points) ? [] : [index];
    });
    expect(faults).toEqual([]);
  });
});
