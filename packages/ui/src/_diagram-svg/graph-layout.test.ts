// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { clearLines } from './clear-lines';
import { widenFrames } from './widen-frames';
import { compoundLayout } from './compound-layout';
import { fitCanvas } from './fit-canvas';
import { type Box, type GraphInput, type GraphLayout, layoutGraph, type Point } from './graph-layout';
import { nestedLayout } from './nested-layout';
import { reserveLoops } from './self-loops';

/** mulberry32: the same seed gives the same graphs. */
const randomFrom = (seed: number) => {
  let state = seed;
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    const a = Math.imul(state ^ (state >>> 15), 1 | state);
    const b = (a + Math.imul(a ^ (a >>> 7), 61 | a)) ^ a;
    return ((b ^ (b >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (min: number, max: number): number => min + Math.floor(next() * (max - min + 1)) };
};

type Group = GraphInput['groups'][number];

const depthOf = (groups: readonly Group[], index: number): number => {
  const parent = groups[index]?.parent;
  return parent === undefined ? 1 : 1 + depthOf(groups, parent);
};

/** `index` and every group around it. */
const chainOf = (groups: readonly Group[], index: number | undefined): readonly number[] => (index === undefined ? [] : [index, ...chainOf(groups, groups[index]?.parent)]);

const graphOf = (seed: number, direction: GraphInput['direction']): GraphInput => {
  const { next, int } = randomFrom(seed);
  const max = seed % 10 === 0;
  const nodeCount = max ? 40 : int(1, 40);
  const edgeCount = max ? 60 : seed % 10 === 1 ? 0 : int(0, 60);
  const groupCount = Math.min(max ? 8 : int(0, 8), nodeCount);
  const groups = Array.from({ length: groupCount }).reduce<readonly Group[]>((built) => {
    const parents = built.flatMap((_, index) => (depthOf(built, index) < 3 ? [index] : []));
    const parent = parents.length > 0 && next() < 0.6 ? parents[int(0, parents.length - 1)] : undefined;
    return [...built, { titleWidth: int(20, 400), titleHeight: int(16, 48), parent }];
  }, []);
  // Every group without a child group gets a node, so none is empty.
  const leaves = groups.flatMap((_, index) => (groups.some((group) => group.parent === index) ? [] : [index]));
  const nodes = Array.from({ length: nodeCount }, (_, index) => ({
    width: int(40, 190),
    height: int(32, 70),
    group: leaves[index] ?? (groupCount > 0 && next() < 0.6 ? int(0, groupCount - 1) : undefined),
  }));
  const edges = Array.from({ length: edgeCount }, () => {
    const from = int(0, nodeCount - 1);
    const to = next() < 0.1 ? from : int(0, nodeCount - 1);
    return { from, to, label: next() < 0.7 ? { width: int(10, 168), height: 16 * int(1, 3) } : undefined };
  });
  return { direction, nodes, groups, edges };
};

// The size class follows the last digit of the seed and the direction the one before it, so each class runs both ways.
const GRAPHS = Array.from({ length: 100 }, (_, seed) => ({ seed, input: graphOf(seed, Math.floor(seed / 10) % 2 === 0 ? 'down' : 'right') }));

type Sized = { readonly width: number; readonly height: number };

/** Measured text gives sizes that are not whole numbers, where rounding shows. */
const scaled = (input: GraphInput, by: number): GraphInput => {
  const size = <T extends Sized>(box: T): T => ({ ...box, width: box.width * by, height: box.height * by });
  return {
    ...input,
    nodes: input.nodes.map(size),
    groups: input.groups.map((group) => ({ ...group, titleWidth: group.titleWidth * by, titleHeight: group.titleHeight * by })),
    edges: input.edges.map((edge) => (edge.label === undefined ? edge : { ...edge, label: size(edge.label) })),
  };
};

const SCALED = GRAPHS.map(({ seed, input }) => ({ seed, input: scaled(input, 1.1) }));

/** Seeds on which the compound layout threw or broke a property. */
const HARD_SEEDS = [170, 360, 468, 473, 900, 1150, 2070, 2310];

/** The smallest graph seen to break it, with sizes picked for the test. */
const SMALL_CASE: GraphInput = {
  direction: 'down',
  nodes: [0, 1, 2, undefined, 1, undefined, undefined, undefined].map((group) => ({ width: 80, height: 40, group })),
  groups: [undefined, 0, undefined].map((parent) => ({ titleWidth: 100, titleHeight: 24, parent })),
  edges: [
    [0, 0, 0],
    [1, 2, 1],
    [2, 0, 0],
    [0, 4, 0],
    [7, 0, 0],
    [7, 7, 1],
    [0, 0, 0],
    [2, 4, 0],
    [5, 6, 1],
    [5, 6, 1],
    [3, 0, 0],
    [4, 7, 0],
  ].map(([from = 0, to = 0, labelled]) => ({ from, to, label: labelled === 1 ? { width: 60, height: 16 } : undefined })),
};

const EPSILON = 0.001;
const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width - EPSILON && b.x < a.x + a.width - EPSILON && a.y < b.y + b.height - EPSILON && b.y < a.y + a.height - EPSILON;
const holds = (outer: Box, inner: Box): boolean =>
  inner.x >= outer.x - EPSILON && inner.y >= outer.y - EPSILON && inner.x + inner.width <= outer.x + outer.width + EPSILON && inner.y + inner.height <= outer.y + outer.height + EPSILON;

const boxAt = (boxes: readonly Box[], index: number): Box => {
  const box = boxes[index];
  if (box === undefined) throw new Error(`no box ${index}`);
  return box;
};

const labelsOf = (layout: GraphLayout): readonly Box[] => layout.edges.flatMap((edge) => (edge.label === undefined ? [] : [edge.label]));

const outOfBounds = (layout: GraphLayout): readonly unknown[] => {
  const boxes = [...layout.nodes, ...layout.groups, ...labelsOf(layout), ...layout.edges.flatMap((edge) => edge.points.map((point) => ({ ...point, width: 0, height: 0 })))];
  const canvas = { x: 0, y: 0, width: layout.width, height: layout.height };
  return boxes.filter((box) => !Object.values(box).every(Number.isFinite) || !holds(canvas, box));
};

const nodeFaults = (input: GraphInput, layout: GraphLayout): readonly string[] =>
  input.nodes.flatMap((node, index) => {
    const box = boxAt(layout.nodes, index);
    const own = chainOf(input.groups, node.group);
    const onNodes = layout.nodes.flatMap((other, at) => (at > index && overlaps(box, other) ? [`node ${index} on node ${at}`] : []));
    const onGroups = layout.groups.flatMap((group, at) => {
      if (own.includes(at)) return holds(group, box) ? [] : [`node ${index} outside group ${at}`];
      return overlaps(box, group) ? [`node ${index} on foreign group ${at}`] : [];
    });
    return [...onNodes, ...onGroups];
  });

const groupFaults = (input: GraphInput, layout: GraphLayout): readonly string[] =>
  input.groups.flatMap((group, index) => {
    const box = boxAt(layout.groups, index);
    const { titleHeight, titleWidth } = group;
    const below = { x: box.x, y: box.y + titleHeight, width: box.width, height: box.height - titleHeight };
    const members = [
      ...input.nodes.flatMap((node, at) => (node.group === index ? [{ name: `node ${at}`, box: boxAt(layout.nodes, at) }] : [])),
      ...input.groups.flatMap((child, at) => (child.parent === index ? [{ name: `group ${at}`, box: boxAt(layout.groups, at) }] : [])),
    ];
    const inTitle = members.flatMap((member) => (holds(below, member.box) ? [] : [`${member.name} in the title of group ${index} or outside it`]));
    const narrow = box.width >= titleWidth - EPSILON ? [] : [`group ${index} narrower than its title`];
    const onGroups = layout.groups.flatMap((other, at) => {
      const related = chainOf(input.groups, index).includes(at) || chainOf(input.groups, at).includes(index);
      return at > index && !related && overlaps(box, other) ? [`group ${index} on group ${at}`] : [];
    });
    return [...inTitle, ...narrow, ...onGroups];
  });

const titlesOf = (input: GraphInput, layout: GraphLayout): readonly Box[] =>
  input.groups.map(({ titleWidth, titleHeight }, index) => ({ ...boxAt(layout.groups, index), width: titleWidth, height: titleHeight }));

const labelFaults = (input: GraphInput, layout: GraphLayout): readonly string[] => {
  const labels = labelsOf(layout);
  const titles = titlesOf(input, layout);
  return labels.flatMap((label, index) => [
    ...layout.nodes.flatMap((node, at) => (overlaps(label, node) ? [`label ${index} on node ${at}`] : [])),
    ...labels.flatMap((other, at) => (at > index && overlaps(label, other) ? [`label ${index} on label ${at}`] : [])),
    ...titles.flatMap((title, at) => (overlaps(label, title) ? [`label ${index} on title ${at}`] : [])),
  ]);
};

const distanceTo = (point: Point, a: Point, b: Point): number => {
  const run = { x: b.x - a.x, y: b.y - a.y };
  const length = run.x ** 2 + run.y ** 2;
  const along = length === 0 ? 0 : Math.min(Math.max(((point.x - a.x) * run.x + (point.y - a.y) * run.y) / length, 0), 1);
  return Math.hypot(point.x - a.x - along * run.x, point.y - a.y - along * run.y);
};

/** Whether the line runs through the label's box. */
const carries = (points: readonly Point[], label: Box): boolean => {
  const centre = { x: label.x + label.width / 2, y: label.y + label.height / 2 };
  return points.slice(1).some((to, at) => distanceTo(centre, points[at] ?? to, to) <= EPSILON);
};

const sizeFaults = (input: GraphInput, layout: GraphLayout): readonly string[] => [
  ...input.nodes.flatMap((node, i) => (Math.abs(boxAt(layout.nodes, i).width - node.width) > EPSILON || Math.abs(boxAt(layout.nodes, i).height - node.height) > EPSILON ? [`node ${i} resized`] : [])),
  ...input.edges.flatMap((edge, i) => {
    const label = layout.edges[i]?.label;
    return label?.width !== edge.label?.width || label?.height !== edge.label?.height ? [`label ${i} resized`] : [];
  }),
];

const lineFaults = (input: GraphInput, layout: GraphLayout): readonly string[] =>
  input.edges.flatMap((edge, i) => {
    const drawn = layout.edges[i];
    const points = drawn?.points ?? [];
    const off = drawn?.label === undefined || carries(points, drawn.label) ? [] : [`label ${i} off its line`];
    const ends = [
      { name: `edge ${i} start`, point: points[0], box: boxAt(layout.nodes, edge.from) },
      { name: `edge ${i} end`, point: points.at(-1), box: boxAt(layout.nodes, edge.to) },
    ].flatMap(({ name, point, box }) => (point !== undefined && onBorder(box, point) ? [] : [name]));
    return [...off, ...ends];
  });

// What a node with self loops keeps to its right: a gap, the widest loop and a lane; the loops stacked, with a lane above and below.
const LOOP_GAP = 12;
const STACK_GAP = 8;
const LANE = 8;

const loopsOf = (input: GraphInput, node: number) => input.edges.flatMap((edge, index) => (edge.from === node && edge.to === node ? [{ index, size: edge.label ?? { width: 24, height: 24 } }] : []));

const roomsIn = (input: GraphInput, layout: GraphLayout): readonly Box[] =>
  layout.nodes.map((box, node) => {
    const loops = loopsOf(input, node);
    if (loops.length === 0) return box;
    const stack = loops.reduce((sum, { size }) => sum + size.height, STACK_GAP * (loops.length - 1));
    const height = Math.max(box.height, stack) + 2 * LANE;
    return { x: box.x, y: box.y - (height - box.height) / 2, width: box.width + LOOP_GAP + Math.max(...loops.map(({ size }) => size.width)) + LANE, height };
  });

/** Checks a property of boxes with each looped node grown to its room, and the loops inside it left out. */
const withRooms =
  (check: (input: GraphInput, layout: GraphLayout) => readonly string[]) =>
  (input: GraphInput, layout: GraphLayout): readonly string[] =>
    check(input, { ...layout, nodes: roomsIn(input, layout), edges: layout.edges.map((drawn, i) => (input.edges[i]?.from === input.edges[i]?.to ? { points: [] } : drawn)) });

const onBorder = (box: Box, point: Point): boolean =>
  holds(box, { ...point, width: 0, height: 0 }) && [point.x - box.x, box.x + box.width - point.x, point.y - box.y, box.y + box.height - point.y].some((gap) => Math.abs(gap) <= EPSILON);

/** Whether the segment goes through the inside of the box; running along its border does not count. */
const enters = (from: Point, to: Point, box: Box): boolean => {
  const inner = { x: box.x + EPSILON, y: box.y + EPSILON, width: box.width - 2 * EPSILON, height: box.height - 2 * EPSILON };
  const [start, end] = (['x', 'y'] as const).reduce<readonly [number, number]>(
    ([low, high], axis) => {
      const size = axis === 'x' ? inner.width : inner.height;
      const run = to[axis] - from[axis];
      if (run === 0) return from[axis] >= inner[axis] && from[axis] <= inner[axis] + size ? [low, high] : [1, 0];
      const a = (inner[axis] - from[axis]) / run;
      const b = (inner[axis] + size - from[axis]) / run;
      return [Math.max(low, Math.min(a, b)), Math.min(high, Math.max(a, b))];
    },
    [0, 1],
  );
  return start < end;
};

const segmentsOf = (points: readonly Point[]): readonly (readonly [Point, Point])[] => points.slice(1).map((to, at) => [points[at] ?? to, to]);

const turn = (a: Point, b: Point, c: Point): number => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
const crosses = ([a, b]: readonly [Point, Point], [c, d]: readonly [Point, Point]): boolean => turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;

const extentOf = ({ points, label }: GraphLayout['edges'][number]): Box => {
  const boxes = [...points.map((point) => ({ ...point, width: 0, height: 0 })), ...(label === undefined ? [] : [label])];
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y };
};

const loopFaults = (input: GraphInput, layout: GraphLayout): readonly string[] => {
  const rooms = roomsIn(input, layout);
  return input.nodes.flatMap((_, node) => {
    const box = boxAt(layout.nodes, node);
    const loops = loopsOf(input, node).map(({ index, size }) => ({ index, size, drawn: layout.edges[index] ?? { points: [] } }));
    return loops.flatMap(({ index, size, drawn }, at) => {
      const [first] = drawn.points;
      const last = drawn.points.at(-1);
      const extent = extentOf(drawn);
      const ends = first !== undefined && last !== undefined && onBorder(box, first) && onBorder(box, last) && Math.hypot(first.x - last.x, first.y - last.y) > EPSILON;
      const kept = holds(boxAt(rooms, node), extent) && extent.x + extent.width <= box.x + box.width + LOOP_GAP + size.width + EPSILON;
      const clashes = loops.slice(at + 1).flatMap((other) => {
        const onLine = segmentsOf(drawn.points).some((segment) => segmentsOf(other.drawn.points).some((next) => crosses(segment, next)));
        const onLabel = [
          [drawn, other.drawn],
          [other.drawn, drawn],
        ].some(([line, labelled]) => labelled?.label !== undefined && segmentsOf(line?.points ?? []).some(([from, to]) => labelled.label !== undefined && enters(from, to, labelled.label)));
        const stacked = drawn.label !== undefined && other.drawn.label !== undefined && overlaps(drawn.label, other.drawn.label);
        return onLine || onLabel || stacked ? [`loop ${index} on loop ${other.index}`] : [];
      });
      return [...(ends ? [] : [`loop ${index} not on its node at two points`]), ...(kept ? [] : [`loop ${index} outside its room`]), ...clashes];
    });
  });
};

/** An edge to another node must not run through a loop of either of its ends. */
const passFaults = (input: GraphInput, layout: GraphLayout): readonly string[] =>
  input.edges.flatMap((edge, i) => {
    if (edge.from === edge.to) return [];
    const segments = segmentsOf(layout.edges[i]?.points ?? []);
    return [...loopsOf(input, edge.from), ...loopsOf(input, edge.to)].flatMap(({ index }) => {
      const extent = extentOf(layout.edges[index] ?? { points: [] });
      return segments.some(([from, to]) => enters(from, to, extent)) ? [`edge ${i} through loop ${index}`] : [];
    });
  });

type Check = (input: GraphInput, layout: GraphLayout) => readonly unknown[];

const CHECKS: readonly (readonly [string, Check])[] = [
  ['keeps every coordinate finite and inside the canvas', (_, layout) => outOfBounds(layout)],
  ['gives each node and label a box of the size asked for, in order', sizeFaults],
  ['keeps nodes and their loop rooms apart, inside their groups and outside the others', withRooms(nodeFaults)],
  ['keeps titles free, groups wide enough for them, and unrelated groups apart', withRooms(groupFaults)],
  ['keeps labels off nodes, loop rooms, each other and group titles', withRooms(labelFaults)],
  ['keeps each line on its nodes and each label on its line', lineFaults],
  ['draws each self loop beside its node, clear of the other loops', loopFaults],
  ['keeps other edges out of the loops of their ends', passFaults],
];

/** The first few faults of each graph that has any, or that cannot be laid out. */
const failing = (graphs: readonly { readonly seed: number; readonly input: GraphInput }[], layoutOf: (input: GraphInput) => GraphLayout, check: Check): readonly unknown[] =>
  graphs.flatMap(({ seed, input }): readonly unknown[] => {
    try {
      const faults = check(input, layoutOf(input));
      return faults.length === 0 ? [] : [{ seed, direction: input.direction, count: faults.length, first: faults.slice(0, 3) }];
    } catch (error) {
      return [{ seed, direction: input.direction, thrown: String(error) }];
    }
  });

const PINNED = [...HARD_SEEDS.flatMap((seed) => (['down', 'right'] as const).map((direction) => ({ seed, input: graphOf(seed, direction) }))), { seed: -1, input: SMALL_CASE }];

describe('the generated graphs', () => {
  it('cover the shapes the properties are about', () => {
    const inputs = GRAPHS.map(({ input }) => input);
    expect(inputs.some((input) => input.edges.some((edge) => edge.from === edge.to && edge.label !== undefined))).toBe(true);
    expect(inputs.some((input) => input.edges.some((edge, i) => edge.label !== undefined && input.edges.some((other, j) => i !== j && other.from === edge.from && other.to === edge.to)))).toBe(true);
    expect(inputs.some((input) => input.edges.some((edge) => input.nodes[edge.from]?.group !== input.nodes[edge.to]?.group))).toBe(true);
    expect(inputs.some((input) => input.groups.some((_, i) => depthOf(input.groups, i) === 3))).toBe(true);
    expect(inputs.some((input) => input.groups.some((_, i) => input.nodes.every((node) => node.group !== i)))).toBe(true);
    expect(inputs.some((input) => input.edges.length === 0)).toBe(true);
    const looped = inputs.flatMap((input) => input.nodes.map((node, i) => ({ input, node, i, loops: loopsOf(input, i) })).filter(({ loops }) => loops.length > 0));
    expect(looped.some(({ node, loops }) => loops.reduce((sum, { size }) => sum + size.height, 0) > node.height)).toBe(true);
    expect(looped.some(({ input, i }) => input.direction === 'right' && input.edges.some((edge) => edge.from === i && edge.to !== i))).toBe(true);
    expect(looped.some(({ input, node }) => node.group !== undefined && depthOf(input.groups, node.group) === 3)).toBe(true);
    expect(looped.some(({ input, loops }) => loops.some(({ index }) => input.edges[index]?.label === undefined) && loops.some(({ index }) => input.edges[index]?.label !== undefined))).toBe(true);
    for (const direction of ['down', 'right']) {
      const those = inputs.filter((input) => input.direction === direction);
      expect(those.some((input) => input.nodes.length === 40 && input.edges.length === 60 && input.groups.length === 8)).toBe(true);
      expect(those.some((input) => input.edges.length === 0)).toBe(true);
    }
  });
});

const nested = (input: GraphInput): GraphLayout => {
  const { reserved, carve } = reserveLoops(input);
  return fitCanvas(widenFrames(input, carve(clearLines(reserved, nestedLayout(reserved)))));
};

describe.each([
  ['layoutGraph over 100 graphs', GRAPHS, layoutGraph],
  ['layoutGraph over the pinned graphs', PINNED, layoutGraph],
  ['nestedLayout over 100 graphs', GRAPHS, nested],
  ['nestedLayout over the pinned graphs', PINNED, nested],
  ['layoutGraph over graphs of fractional sizes', SCALED, layoutGraph],
  ['nestedLayout over graphs of fractional sizes', SCALED, nested],
])('%s', (_name, graphs, layoutOf) => {
  it.each(CHECKS)('%s', (_property, check) => {
    expect(failing(graphs, layoutOf, check)).toEqual([]);
  });

  it('lays the same input out the same way', () => {
    // A sample, the first two of the largest graphs included: each one is laid out twice.
    for (const { input } of graphs.slice(0, 20)) expect(layoutOf(input)).toEqual(layoutOf(input));
  });
});

const compound = (input: GraphInput): GraphLayout | undefined => {
  const { reserved, carve } = reserveLoops(input);
  const placed = compoundLayout(reserved);
  return placed === undefined ? undefined : fitCanvas(widenFrames(input, carve(clearLines(reserved, placed))));
};

describe('the path layoutGraph takes', () => {
  it('keeps the compound layout when it is sound', () => {
    const input: GraphInput = {
      direction: 'down',
      nodes: [
        { width: 80, height: 40, group: 0 },
        { width: 80, height: 40 },
      ],
      groups: [{ titleWidth: 40, titleHeight: 24 }],
      edges: [{ from: 0, to: 1, label: { width: 40, height: 16 } }],
    };
    expect(layoutGraph(input)).toEqual(compound(input));
    expect(layoutGraph(input)).not.toEqual(nested(input));
  });

  it('nests when dagre throws', () => {
    const input = graphOf(900, 'down');
    expect(compoundLayout(reserveLoops(input).reserved)).toBeUndefined();
    expect(layoutGraph(input)).toEqual(nested(input));
  });

  it('nests when the compound layout puts a node where it does not belong', () => {
    expect(compoundLayout(reserveLoops(SMALL_CASE).reserved)).toBeDefined();
    expect(layoutGraph(SMALL_CASE)).toEqual(nested(SMALL_CASE));
  });

  it('uses the compound layout for a good share of the graphs', () => {
    const kept = GRAPHS.filter(({ input }) => JSON.stringify(layoutGraph(input)) === JSON.stringify(compound(input)));
    expect(kept.length).toBeGreaterThan(30);
  });
});

const node = { width: 80, height: 40 };
const between = (edges: GraphInput['edges'], direction: GraphInput['direction'] = 'down'): GraphLayout => layoutGraph({ direction, nodes: [node, node], groups: [], edges });

describe('layoutGraph', () => {
  it('fits one node without edges', () => {
    expect(layoutGraph({ direction: 'down', nodes: [node], groups: [], edges: [] })).toEqual({ width: 80, height: 40, nodes: [{ x: 0, y: 0, ...node }], groups: [], edges: [] });
  });

  it('draws both ways of a cycle', () => {
    const { edges } = between([
      { from: 0, to: 1 },
      { from: 1, to: 0 },
    ]);
    expect(edges.map((edge) => edge.points.length >= 2)).toEqual([true, true]);
    expect(edges[0]?.points).not.toEqual(edges[1]?.points);
  });

  it('takes no room for an empty graph', () => {
    expect(layoutGraph({ direction: 'down', nodes: [], groups: [], edges: [] })).toEqual({ width: 0, height: 0, nodes: [], groups: [], edges: [] });
  });

  it.each([
    ['without a label', undefined],
    ['with a label', { width: 60, height: 16 }],
  ])('loops a self edge %s out of the node and back', (_name, label) => {
    const layout = layoutGraph({ direction: 'down', nodes: [node], groups: [], edges: [{ from: 0, to: 0, label }] });
    const [edge] = layout.edges;
    const points = edge?.points ?? [];
    const box = boxAt(layout.nodes, 0);
    expect(points.length).toBeGreaterThanOrEqual(3);
    expect(points[0]).not.toEqual(points.at(-1));
    for (const end of [points[0], points.at(-1)]) expect(end?.x).toBeCloseTo(box.x + box.width);
    expect(points.some((point) => point.x > box.x + box.width)).toBe(true);
    expect(edge?.label === undefined).toBe(label === undefined);
  });

  it.each(['down', 'right'] as const)('draws two loops and the edges around them, %s', (direction) => {
    const input: GraphInput = {
      direction,
      nodes: [node, node],
      groups: [],
      edges: [
        { from: 0, to: 0, label: { width: 60, height: 32 } },
        { from: 0, to: 1 },
        { from: 0, to: 0, label: { width: 40, height: 16 } },
        { from: 1, to: 0 },
      ],
    };
    const layout = layoutGraph(input);
    for (const [, check] of CHECKS) expect(check(input, layout)).toEqual([]);
  });

  it('draws three edges between the same pair apart', () => {
    const { edges } = between([
      { from: 0, to: 1 },
      { from: 0, to: 1 },
      { from: 0, to: 1 },
    ]);
    expect(new Set(edges.map((edge) => JSON.stringify(edge.points))).size).toBe(3);
  });

  it('runs rightwards', () => {
    const [a, b] = between([{ from: 0, to: 1 }], 'right').nodes;
    expect(b?.x).toBeGreaterThan(a?.x ?? Number.NaN);
  });

  it('runs downwards', () => {
    const [a, b] = between([{ from: 0, to: 1 }], 'down').nodes;
    expect(b?.y).toBeGreaterThan(a?.y ?? Number.NaN);
  });

  it('nests three groups, each leaving room for its title', () => {
    const groups = [
      { titleWidth: 300, titleHeight: 24 },
      { titleWidth: 40, titleHeight: 24, parent: 0 },
      { titleWidth: 40, titleHeight: 24, parent: 1 },
    ];
    const [outer, middle, inner] = layoutGraph({ direction: 'down', nodes: [{ ...node, group: 2 }], groups, edges: [] }).groups;
    expect(outer?.width).toBeGreaterThanOrEqual(300);
    expect(middle?.y).toBeGreaterThanOrEqual((outer?.y ?? Number.NaN) + 24);
    expect(inner?.y).toBeGreaterThanOrEqual((middle?.y ?? Number.NaN) + 24);
  });
});
