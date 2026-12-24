import { describe, expect, it } from 'vitest';

import { UI_LIMITS } from '../ui-spec';
import { diagramKind } from './diagram';

const numbered = <T>(count: number, of: (i: number) => T): T[] => Array.from({ length: count }, (_, i) => of(i));
const node = (id: string, group?: string) => (group === undefined ? { id, label: id } : { id, label: id, group });
const base = { title: '構成', nodes: [node('a'), node('b')], edges: [{ from: 'a', to: 'b' }] };

const issuesOf = (over: object) => {
  const parsed = diagramKind.props.safeParse({ ...base, ...over });
  return parsed.success ? [] : parsed.error.issues.map(({ path, message }) => ({ path: path.join('.'), message }));
};

const nested = (depth: number) => ({
  groups: numbered(depth, (i) => (i === 0 ? { id: 'g0', label: 'g0' } : { id: `g${i}`, label: `g${i}`, parent: `g${i - 1}` })),
  nodes: [node('a', `g${depth - 1}`), node('b')],
});

describe('diagramKind props', () => {
  const sized = (nodes: number, edges: number, groups: number) => ({
    nodes: numbered(nodes, (i) => node(`n${i}`, i < groups ? `g${i}` : undefined)),
    edges: numbered(edges, () => ({ from: 'n0', to: 'n0' })),
    groups: numbered(groups, (i) => ({ id: `g${i}`, label: 'g' })),
  });

  it('takes a diagram at every limit', () => {
    expect(issuesOf(sized(UI_LIMITS.nodesPerDiagram, UI_LIMITS.edgesPerDiagram, UI_LIMITS.groupsPerDiagram))).toEqual([]);
    expect(issuesOf(nested(UI_LIMITS.groupDepth))).toEqual([]);
    expect(issuesOf({ title: 'x'.repeat(80), nodes: [{ id: 'i'.repeat(40), label: 'l'.repeat(40) }], edges: [] })).toEqual([]);
  });

  it.each([
    ['nodes', sized(41, 0, 0)],
    ['edges', sized(1, 61, 0)],
    ['groups', sized(9, 0, 9)],
    ['nodes', { nodes: [], edges: [] }],
    ['title', { title: 'x'.repeat(81) }],
    ['nodes.0.id', { nodes: [{ id: 'i'.repeat(41), label: 'a' }], edges: [] }],
    ['nodes.0.label', { nodes: [{ id: 'a', label: 'l'.repeat(41) }], edges: [] }],
    ['nodes.0.id', { nodes: [{ id: '', label: 'a' }], edges: [] }],
    ['nodes.0.shape', { nodes: [{ id: 'a', label: 'a', shape: 'star' }], edges: [] }],
    ['edges.0.label', { edges: [{ from: 'a', to: 'b', label: 'l'.repeat(41) }] }],
    ['direction', { direction: 'up' }],
  ])('refuses %s past its limit', (path, over) => {
    expect(issuesOf(over).map((found) => found.path)).toContain(path);
  });

  it.each([
    [{ nodes: [node('a'), node('a')], edges: [] }, 'nodes.1.id', 'id "a" is used twice'],
    [{ nodes: [node('a', 'a'), node('b')], groups: [{ id: 'a', label: 'g' }] }, 'groups.0.id', 'id "a" is used twice'],
    [{ edges: [{ from: 'a', to: 'x' }] }, 'edges.0.to', 'unknown node "x"'],
    [{ edges: [{ from: 'x', to: 'a' }] }, 'edges.0.from', 'unknown node "x"'],
    [{ nodes: [node('a', 'g'), node('b')], groups: [{ id: 'g', label: 'g' }], edges: [{ from: 'a', to: 'g' }] }, 'edges.0.to', '"g" is a group; connect nodes'],
    [{ nodes: [node('a', 'x'), node('b')] }, 'nodes.0.group', 'unknown group "x"'],
    [{ nodes: [node('a', 'g'), node('b')], groups: [{ id: 'g', label: 'g', parent: 'x' }] }, 'groups.0.parent', 'unknown group "x"'],
    [
      {
        nodes: [node('a', 'g'), node('b')],
        groups: [
          { id: 'g', label: 'g', parent: 'h' },
          { id: 'h', label: 'h', parent: 'g' },
        ],
      },
      'groups.0.parent',
      'groups must not contain each other in a cycle',
    ],
    [nested(4), 'groups.3.parent', 'groups nest at most 3 deep'],
    [{ groups: [{ id: 'g', label: 'g' }] }, 'groups.0', 'a group needs at least one node'],
  ])('refuses %j at %s', (over, path, message) => {
    expect(issuesOf(over)).toEqual([{ path, message }]);
  });

  it.each([
    [{ nodes: [{ id: 'a', label: '   ' }, node('b')] }, 'nodes.0.label'],
    [{ nodes: [node('a', 'g'), node('b')], groups: [{ id: 'g', label: '\u3000\n' }] }, 'groups.0.label'],
    [{ edges: [{ from: 'a', to: 'b', label: ' ' }] }, 'edges.0.label'],
  ])('refuses the blank label of %j', (over, path) => {
    expect(issuesOf(over)).toEqual([{ path, message: 'a label needs a character other than whitespace' }]);
  });

  it.each([
    ...['box', 'round', 'decision', 'database', 'queue', 'person', 'external'].map((shape) => ({ nodes: [{ id: 'a', label: 'a', shape }], edges: [] })),
    ...['solid', 'dashed'].map((line) => ({ edges: [{ from: 'a', to: 'b', line }] })),
    ...['end', 'both', 'none'].map((arrow) => ({ edges: [{ from: 'a', to: 'b', arrow }] })),
    { direction: 'down' },
    { direction: 'right' },
  ])('takes %j', (over) => {
    expect(issuesOf(over)).toEqual([]);
  });

  it('reports its own rules as custom issues', () => {
    const { error } = diagramKind.props.safeParse({ ...base, edges: [{ from: 'a', to: 'x' }] });
    expect(error?.issues).toEqual([{ code: 'custom', path: ['edges', 0, 'to'], message: 'unknown node "x"' }]);
  });

  it('takes a group whose only nodes are in a group inside it', () => {
    expect(issuesOf(nested(2))).toEqual([]);
  });

  it('takes ids such as __proto__ and constructor, and a node in no group called toString', () => {
    expect(issuesOf({ nodes: [node('__proto__'), node('constructor')], edges: [{ from: '__proto__', to: 'constructor' }] })).toEqual([]);
    expect(issuesOf({ edges: [{ from: 'a', to: 'toString' }] })).toEqual([{ path: 'edges.0.to', message: 'unknown node "toString"' }]);
  });

  it('does not walk the groups of a diagram that is over the limit', () => {
    const groups = numbered(20_000, (i) => ({ id: `g${i}`, label: 'g', parent: `g${(i + 1) % 20_000}` }));
    expect(issuesOf({ groups }).map((found) => found.path)).toEqual(['groups']);
  });
});

describe('diagramKind summary and values', () => {
  const summarize = (over: object) => diagramKind.summarize(diagramKind.props.parse({ ...base, ...over }), []);

  it('summarizes the example', () => {
    expect(diagramKind.summarize(diagramKind.props.parse(diagramKind.example.elements['diagram']?.props), [])).toBe('Diagram「構成」3 ノード, 2 線: bot →(MCP) Worker; Worker → D1');
  });

  it('writes both ways and no direction as their own marks', () => {
    expect(
      summarize({
        edges: [
          { from: 'a', to: 'b', arrow: 'both', label: '同期' },
          { from: 'b', to: 'a', arrow: 'none' },
        ],
      }),
    ).toBe('Diagram「構成」2 ノード, 2 線: a ↔(同期) b; b — a');
  });

  it('stops at the node and line counts when there are no lines', () => {
    expect(summarize({ edges: [] })).toBe('Diagram「構成」2 ノード, 0 線');
  });

  it('lists six lines and counts the rest', () => {
    const edges = numbered(8, () => ({ from: 'a', to: 'b' }));
    expect(summarize({ edges: edges.slice(0, 6) })).toBe(`Diagram「構成」2 ノード, 6 線: ${numbered(6, () => 'a → b').join('; ')}`);
    expect(summarize({ edges })).toBe(`Diagram「構成」2 ノード, 8 線: ${numbered(6, () => 'a → b').join('; ')}; ほか 2 線`);
  });

  it('counts 10 values for each node, line and group', () => {
    expect(diagramKind.drawnValues?.(diagramKind.props.parse(base))).toBe(30);
    expect(diagramKind.drawnValues?.(diagramKind.props.parse(diagramKind.example.elements['diagram']?.props))).toBe(60);
  });
});
