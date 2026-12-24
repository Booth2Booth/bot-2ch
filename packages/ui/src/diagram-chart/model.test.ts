// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { diagramModel, diagramTable, nodeSize, SHAPES, type DiagramChartProps } from './model';

const example: DiagramChartProps = {
  title: '構成',
  direction: 'right',
  nodes: [
    { id: 'bot', label: 'bot', shape: 'person' },
    { id: 'worker', label: 'Worker', group: 'cf' },
    { id: 'd1', label: 'D1', shape: 'database', group: 'cf' },
  ],
  groups: [{ id: 'cf', label: 'Cloudflare' }],
  edges: [
    { from: 'bot', to: 'worker', label: 'MCP' },
    { from: 'worker', to: 'd1' },
  ],
};

const LONG = ['あ'.repeat(40), 'W'.repeat(40)] as const;

describe('diagramTable', () => {
  it('reads each line as from, label and to, naming the group of a node', () => {
    expect(diagramTable(example)).toEqual({
      columns: ['元', '説明', '先'],
      rows: [
        ['bot', 'MCP', 'Worker（Cloudflare）'],
        ['Worker（Cloudflare）', '', 'D1（Cloudflare）'],
      ],
    });
  });

  it('says both ways and no direction in words, and gives a node without lines its own row', () => {
    const table = diagramTable({
      title: 't',
      nodes: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'c', label: 'C' },
      ],
      edges: [
        { from: 'a', to: 'b', label: '同期', arrow: 'both' },
        { from: 'a', to: 'b', arrow: 'none' },
      ],
    });
    expect(table.rows).toEqual([
      ['A', '同期（双方向）', 'B'],
      ['A', '（向きなし）', 'B'],
      ['C', '', ''],
    ]);
  });
});

describe('nodeSize', () => {
  it.each(SHAPES)('keeps the text inside a %s', (shape) => {
    for (const label of LONG) {
      const { width, height, block, textTop } = nodeSize(shape, label);
      expect(block.lines.join('')).toBe(label);
      expect(textTop).toBeGreaterThanOrEqual(0);
      expect(textTop + block.height).toBeLessThanOrEqual(height);
      expect(block.width).toBeLessThanOrEqual(width);
      // The corners of the text are inside a diamond when their shares of its two half axes add to 1 or less.
      const diamondShare = shape === 'decision' ? block.width / width + block.height / height : 0;
      expect(diamondShare).toBeLessThanOrEqual(1);
    }
  });
});

describe('diagramModel', () => {
  it('places the example: left to right, the two Cloudflare nodes inside their frame', () => {
    const { nodes, groups, edges } = diagramModel(example);
    const [bot, worker, d1] = nodes;
    const [frame] = groups;
    if (bot === undefined || worker === undefined || d1 === undefined || frame === undefined) throw new Error('missing');
    expect(bot.box.x).toBeLessThan(worker.box.x);
    expect(worker.box.x).toBeLessThan(d1.box.x);
    for (const { box } of [worker, d1]) {
      expect(box.x).toBeGreaterThanOrEqual(frame.box.x);
      expect(box.x + box.width).toBeLessThanOrEqual(frame.box.x + frame.box.width);
    }
    expect(edges[0]?.label?.block.lines).toEqual(['MCP']);
    expect(edges[1]?.label).toBeUndefined();
  });

  it('ends a line on the outline of a decision, not on its bounding box', () => {
    const { nodes, edges } = diagramModel({
      title: 't',
      nodes: [
        { id: 'a', label: '開始' },
        { id: 'b', label: '判定', shape: 'decision' },
        { id: 'c', label: 'はい' },
        { id: 'd', label: 'いいえ' },
      ],
      edges: [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c' },
        { from: 'b', to: 'd' },
      ],
    });
    const box = nodes[1]?.box;
    if (box === undefined) throw new Error('missing');
    const ends = [edges[0]?.points.at(-1), edges[1]?.points[0], edges[2]?.points[0]];
    for (const point of ends) {
      if (point === undefined) throw new Error('missing');
      expect(Math.abs(point.x - box.x - box.width / 2) / (box.width / 2) + Math.abs(point.y - box.y - box.height / 2) / (box.height / 2)).toBeCloseTo(1, 5);
    }
  });

  it.each(['待つ', 'あ'.repeat(40)])('keeps the label of a line to itself (%s) clear of the loop', (label) => {
    const { edges, width } = diagramModel({ title: 't', nodes: [{ id: 'a', label: '再送' }], edges: [{ from: 'a', to: 'a', label }] });
    const [loop] = edges;
    if (loop?.label === undefined) throw new Error('missing');
    const { box, block } = loop.label;
    expect(Math.max(...loop.points.map(({ x }) => x))).toBeLessThanOrEqual(box.x);
    expect(block.width).toBeLessThanOrEqual(box.width);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  });

  it('draws ids such as __proto__ and constructor like any other id', () => {
    const of = (first: string, second: string): DiagramChartProps => ({
      title: 't',
      nodes: [
        { id: first, label: 'A', group: second === 'b' ? 'g' : 'toString' },
        { id: second, label: 'B' },
      ],
      groups: [{ id: second === 'b' ? 'g' : 'toString', label: 'G' }],
      edges: [{ from: first, to: second }],
    });
    expect(diagramModel(of('__proto__', 'constructor'))).toEqual(diagramModel(of('a', 'b')));
    expect(diagramTable(of('__proto__', 'constructor'))).toEqual(diagramTable(of('a', 'b')));
  });
});
