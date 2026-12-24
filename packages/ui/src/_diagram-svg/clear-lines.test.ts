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

const crossings = (input: GraphInput, layout: GraphLayout): readonly string[] => {
  const titles = input.groups.map(({ titleWidth, titleHeight }, index) => ({ x: layout.groups[index]?.x ?? 0, y: layout.groups[index]?.y ?? 0, width: titleWidth, height: titleHeight }));
  return input.edges.flatMap((edge, i) => {
    const points = layout.edges[i]?.points ?? [];
    const through = (box: Box): boolean => points.slice(1).some((to, at) => enters(points[at] ?? to, to, box));
    return [
      ...layout.nodes.flatMap((box, node) => (node !== edge.from && node !== edge.to && through(box) ? [`edge ${i} through node ${node}`] : [])),
      ...titles.flatMap((box, group) => (through(box) ? [`edge ${i} through title ${group}`] : [])),
    ];
  });
};

describe.each([
  ['the architecture example', ARCHITECTURE],
  ['the line that comes out of a bystander', BEHIND_A_NODE],
  ['the catalog example', EXAMPLE],
])('the lines of %s', (_name, graph) => {
  it.each(['down', 'right'] as const)('keep out of other nodes and titles, %s', (direction) => {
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
