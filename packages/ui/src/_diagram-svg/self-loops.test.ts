// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { Box, GraphInput, GraphLayout, Point } from './graph-layout';
import { reserveLoops } from './self-loops';

const node = { width: 80, height: 40 };

const graph = (edges: GraphInput['edges']): GraphInput => ({ direction: 'right', nodes: [node, node], groups: [], edges });

/** a has a labelled loop, and an edge to b. */
const input = graph([
  { from: 0, to: 0, label: { width: 60, height: 16 } },
  { from: 0, to: 1 },
]);

// a's footprint: 80 + 12 + 60 + 8 wide, 40 + 2 x 8 high.
const room: Box = { x: 0, y: 0, width: 160, height: 56 };
const other: Box = { x: 300, y: 8, width: 80, height: 40 };

const carved = (points: readonly Point[]): GraphLayout => reserveLoops(input).carve({ width: 0, height: 0, nodes: [room, other], groups: [], edges: [{ points }] });

const edgeFrom = (start: Point): readonly Point[] => carved([start, { x: 300, y: 28 }]).edges[1]?.points ?? [];

describe('reserveLoops', () => {
  it('grows a looped node and takes its self loops out', () => {
    const { reserved } = reserveLoops(input);
    expect(reserved.nodes).toEqual([{ width: 160, height: 56 }, node]);
    expect(reserved.edges).toEqual([{ from: 0, to: 1 }]);
  });

  it('leaves a graph without self loops as it is', () => {
    const plain = graph([{ from: 0, to: 1 }]);
    expect(reserveLoops(plain).reserved).toEqual(plain);
  });

  it('grows the footprint with the stack of loops', () => {
    const { reserved } = reserveLoops(graph([0, 1].map(() => ({ from: 0, to: 0, label: { width: 40, height: 48 } }))));
    expect(reserved.nodes[0]).toEqual({ width: 140, height: 48 + 48 + 8 + 16 });
  });

  it('puts the node at the left of its footprint and the loop beside it', () => {
    const layout = carved([
      { x: 160, y: 28 },
      { x: 300, y: 28 },
    ]);
    expect(layout.nodes).toEqual([{ x: 0, y: 8, width: 80, height: 40 }, other]);
    expect(layout.edges[0]).toEqual({
      label: { x: 92, y: 20, width: 60, height: 16 },
      points: [
        { x: 80, y: 24 },
        { x: 92, y: 24 },
        { x: 122, y: 24 },
        { x: 122, y: 32 },
        { x: 92, y: 32 },
        { x: 80, y: 32 },
      ],
    });
  });

  it.each<readonly [string, Point, readonly Point[]]>([
    [
      'from the right, over the lane above',
      { x: 160, y: 10 },
      [
        { x: 60, y: 8 },
        { x: 60, y: 0 },
        { x: 160, y: 0 },
        { x: 160, y: 10 },
      ],
    ],
    [
      'from the right, under the lane below',
      { x: 160, y: 50 },
      [
        { x: 60, y: 48 },
        { x: 60, y: 56 },
        { x: 160, y: 56 },
        { x: 160, y: 50 },
      ],
    ],
    [
      'from above the loops, along the top',
      { x: 120, y: 0 },
      [
        { x: 60, y: 8 },
        { x: 60, y: 0 },
        { x: 120, y: 0 },
      ],
    ],
    [
      'from above the node, straight down',
      { x: 40, y: 0 },
      [
        { x: 40, y: 8 },
        { x: 40, y: 0 },
      ],
    ],
    ['on the node already', { x: 0, y: 28 }, [{ x: 0, y: 28 }]],
  ])('carries an edge leaving a looped node %s', (_name, start, way) => {
    expect(edgeFrom(start)).toEqual([...way, { x: 300, y: 28 }]);
  });
});
