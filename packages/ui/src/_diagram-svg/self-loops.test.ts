// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { Box, GraphInput, GraphLayout } from './graph-layout';
import { loopSelfEdges } from './self-loops';

const box = (x: number, y: number, width: number, height: number): Box => ({ x, y, width, height });

const node = box(100, 100, 80, 40);
const far = box(600, 108, 40, 24);
const nextTo = box(192, 108, 40, 24);

const graph = (labelled: boolean, others: number): GraphInput => ({
  direction: 'down',
  nodes: Array.from({ length: others + 1 }, () => ({ width: 80, height: 40 })),
  groups: [],
  edges: [{ from: 0, to: 0, label: labelled ? { width: 40, height: 24 } : undefined }],
});

const loopOf = (labelled: boolean, others: readonly Box[], room: Box) => {
  const layout: GraphLayout = { width: 0, height: 0, nodes: [node, ...others], groups: [], edges: [{ points: [], label: room }] };
  return loopSelfEdges(layout, graph(labelled, others.length)).edges[0];
};

describe('loopSelfEdges', () => {
  it('brings a far loop next to its node', () => {
    const loop = loopOf(true, [], far);
    expect(loop?.label).toEqual(nextTo);
    expect(loop?.points).toEqual([
      { x: 180, y: 112 },
      { x: 212, y: 112 },
      { x: 212, y: 128 },
      { x: 180, y: 128 },
    ]);
  });

  it('takes the next side when one is occupied', () => {
    expect(loopOf(true, [box(200, 100, 80, 40)], far)?.label).toEqual(box(48, 108, 40, 24));
  });

  it('leaves the loop where it is when every side is occupied', () => {
    const around = [box(200, 100, 80, 40), box(0, 100, 80, 40), box(100, 150, 80, 40), box(100, 50, 80, 40)];
    expect(loopOf(true, around, far)?.label).toEqual(far);
  });

  it('uses a narrower gap when a neighbour stands close', () => {
    const neighbours = [box(212, 100, 80, 40), box(0, 100, 80, 40), box(100, 150, 80, 40), box(100, 50, 80, 40)];
    expect(loopOf(true, neighbours, box(600, 108, 24, 24))?.label).toEqual(box(184, 108, 24, 24));
  });

  it('leaves a loop that is close already', () => {
    const close = box(210, 108, 40, 24);
    expect(loopOf(true, [], close)?.label).toEqual(close);
  });

  it('gives an unlabelled loop no label', () => {
    const loop = loopOf(false, [], far);
    expect(loop?.label).toBeUndefined();
    expect(loop?.points).toHaveLength(4);
  });

  it('keeps two loops of one node apart', () => {
    const layout: GraphLayout = {
      width: 0,
      height: 0,
      nodes: [node],
      groups: [],
      edges: [
        { points: [], label: far },
        { points: [], label: box(700, 108, 40, 24) },
      ],
    };
    const loops = loopSelfEdges(layout, {
      direction: 'down',
      nodes: [{ width: 80, height: 40 }],
      groups: [],
      edges: [
        { from: 0, to: 0, label: { width: 40, height: 24 } },
        { from: 0, to: 0, label: { width: 40, height: 24 } },
      ],
    });
    expect(loops.edges.map((edge) => edge.label)).toEqual([nextTo, box(48, 108, 40, 24)]);
  });
});
