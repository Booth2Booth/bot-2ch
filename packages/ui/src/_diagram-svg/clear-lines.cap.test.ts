// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { clearLines } from './clear-lines';
import { compoundLayout } from './compound-layout';
import type { Box, GraphInput, GraphLayout, Point } from './graph-layout';
import { nestedLayout } from './nested-layout';

const box = (x: number, y: number): Box => ({ x, y, width: 40, height: 40 });
const mid = ({ x, y, width, height }: Box): Point => ({ x: x + width / 2, y: y + height / 2 });

/** A layout in which every line runs straight from the middle of one node to the middle of the other. */
const straightLines = (nodes: readonly Box[], edges: GraphInput['edges']): { readonly input: GraphInput; readonly layout: GraphLayout } => ({
  input: { direction: 'right', nodes: nodes.map(({ width, height }) => ({ width, height })), groups: [], edges },
  layout: {
    width: 600,
    height: 600,
    nodes,
    groups: [],
    edges: edges.map(({ from, to }) => ({ points: [mid(nodes[from] ?? box(0, 0)), mid(nodes[to] ?? box(0, 0))] })),
  },
});

/** Two lines between the same pair, with a node standing between them. */
const TWINS = straightLines(
  [box(0, 100), box(100, 100), box(200, 100)],
  [
    { from: 0, to: 2 },
    { from: 0, to: 2 },
  ],
);

describe('the lines that two detours take', () => {
  it('do not share a lane', () => {
    const { edges } = clearLines(TWINS.input, TWINS.layout);
    expect(edges[0]?.points).not.toEqual(edges[1]?.points);
  });
});

describe('a detour from a node an arrow lands on', () => {
  it('does not set out from where the arrow lands', () => {
    // 0 receives on its right and sends rightwards to 1, past 2. Nodes above and below it leave only its two sides.
    const nodes = [box(100, 100), box(300, 100), box(200, 100), box(100, 55), box(100, 145), box(300, 0)];
    const { input, layout } = straightLines(nodes, [
      { from: 5, to: 0 },
      { from: 0, to: 1 },
    ]);
    const arrival = { x: 140, y: 120 };
    const before: GraphLayout = { ...layout, edges: [{ points: [{ x: 300, y: 20 }, arrival] }, ...layout.edges.slice(1)] };
    const routed = clearLines(input, before).edges[1]?.points;
    expect(routed).not.toEqual(before.edges[1]?.points);
    expect(routed?.[0]).toEqual({ x: 100, y: 120 });
  });
});

describe('the search budget', () => {
  it('leaves every line alone when there is none', () => {
    expect(clearLines(TWINS.input, TWINS.layout, 0).edges).toEqual(TWINS.layout.edges);
  });

  it('is spent in the order the lines were given', () => {
    const changed = Array.from({ length: 200 }, (_, steps) => clearLines(TWINS.input, TWINS.layout, steps).edges.map((line, index) => line.points !== TWINS.layout.edges[index]?.points));
    expect(changed).toContainEqual([true, false]);
    expect(changed).not.toContainEqual([false, true]);
  });

  const hub: GraphInput = {
    direction: 'down',
    nodes: Array.from({ length: 40 }, (_, index) => ({ width: 60, height: 32, group: index % 8 })),
    groups: Array.from({ length: 8 }, () => ({ titleWidth: 60, titleHeight: 24 })),
    edges: Array.from({ length: 60 }, (_, index) => ({ from: 0, to: 1 + (index % 39), label: { width: 168, height: 48 } })),
  };
  const placed = compoundLayout(hub) ?? nestedLayout(hub);

  it('runs out on a hub with sixty labelled lines', () => {
    expect(clearLines(hub, placed)).not.toEqual(clearLines(hub, placed, Number.POSITIVE_INFINITY));
  });

  it('runs out at the same place every time', () => {
    expect(clearLines(hub, placed)).toEqual(clearLines(hub, placed));
  });
});
