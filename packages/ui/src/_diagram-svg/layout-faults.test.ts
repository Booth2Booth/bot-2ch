// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { Box, GraphInput, GraphLayout } from './graph-layout';
import { isSound } from './layout-faults';

const input: GraphInput = {
  direction: 'down',
  nodes: [
    { width: 40, height: 20, group: 1 },
    { width: 40, height: 20 },
    { width: 40, height: 20 },
  ],
  groups: [
    { titleWidth: 50, titleHeight: 20 },
    { titleWidth: 30, titleHeight: 20, parent: 0 },
    { titleWidth: 30, titleHeight: 20 },
  ],
  edges: [
    { from: 0, to: 1, label: { width: 20, height: 10 } },
    { from: 1, to: 0, label: { width: 20, height: 10 } },
  ],
};

const box = (x: number, y: number, width: number, height: number): Box => ({ x, y, width, height });

const outer = box(0, 0, 100, 100);
const inner = box(10, 30, 60, 60);
const apart = box(200, 0, 60, 60);
const first = box(20, 60, 40, 20);
const second = box(120, 120, 40, 20);
const third = box(120, 160, 40, 20);
const labelA = box(120, 60, 20, 10);
const labelB = box(150, 80, 20, 10);

type Parts = { readonly nodes?: readonly Box[]; readonly groups?: readonly Box[]; readonly labels?: readonly Box[] };

const layoutOf = ({ nodes = [first, second, third], groups = [outer, inner, apart], labels = [labelA, labelB] }: Parts): GraphLayout => ({
  width: 300,
  height: 200,
  nodes,
  groups,
  edges: labels.map((label) => ({ points: [{ x: 0, y: 0 }], label })),
});

describe('isSound', () => {
  it('accepts a layout with everything in its place', () => {
    expect(isSound(input, layoutOf({}))).toBe(true);
  });

  it.each<readonly [string, Parts]>([
    ['a coordinate is not finite', { nodes: [first, { ...second, x: Number.NaN }, third] }],
    ['two nodes overlap', { nodes: [first, second, box(140, 130, 40, 20)] }],
    ['a node is outside its group', { nodes: [box(60, 60, 40, 20), second, third] }],
    ['a node is on a foreign group', { nodes: [first, box(230, 30, 40, 20), third] }],
    ['a child group leaves its parent', { groups: [outer, { ...inner, width: 95 }, apart] }],
    ['unrelated groups overlap', { groups: [outer, inner, box(90, 0, 60, 60)] }],
    ['a node is in a title band', { nodes: [{ ...first, y: 40 }, second, third] }],
    ['a child group is in a title band', { groups: [outer, { ...inner, y: 10 }, apart] }],
    ['a group is narrower than its title', { groups: [outer, inner, { ...apart, width: 20 }] }],
    ['a label is on a node', { labels: [box(130, 125, 20, 10), labelB] }],
    ['two labels overlap', { labels: [labelA, box(130, 65, 20, 10)] }],
    ['a label is on title text', { labels: [box(210, 5, 20, 10), labelB] }],
  ])('rejects a layout where %s', (_name, parts) => {
    expect(isSound(input, layoutOf(parts))).toBe(false);
  });
});
