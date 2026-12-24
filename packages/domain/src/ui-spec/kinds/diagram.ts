import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';
import { diagramIDSchema, UI_LIMITS, VALUES_PER_DIAGRAM_ITEM } from '../ui-spec';

const { nodesPerDiagram, edgesPerDiagram, groupsPerDiagram, groupDepth } = UI_LIMITS;
const LISTED_EDGES = 6;

// A blank label draws an empty box, or a gap in a line.
const label = z.string().min(1).max(40).regex(/\S/, 'a label needs a character other than whitespace');
const node = z.object({
  id: diagramIDSchema,
  label,
  shape: z.enum(['box', 'round', 'decision', 'database', 'queue', 'person', 'external']).optional(),
  group: diagramIDSchema.optional(),
});
const group = z.object({ id: diagramIDSchema, label, parent: diagramIDSchema.optional() });
const edge = z.object({
  from: diagramIDSchema,
  to: diagramIDSchema,
  label: label.optional(),
  line: z.enum(['solid', 'dashed']).optional(),
  arrow: z.enum(['end', 'both', 'none']).optional(),
});

const shape = z.object({
  title: z.string().min(1).max(80),
  direction: z.enum(['down', 'right']).optional(),
  nodes: z.array(node).min(1).max(nodesPerDiagram),
  groups: z.array(group).max(groupsPerDiagram).optional(),
  edges: z.array(edge).max(edgesPerDiagram),
});

type Diagram = z.output<typeof shape>;
type Group = z.output<typeof group>;
type Issue = { readonly path: readonly (string | number)[]; readonly message: string };

const groupsOf = ({ groups }: Diagram): readonly Group[] => groups ?? [];

// Ids are whatever a bot wrote, so they are looked up in a Set or a Map and never used as object keys.
const duplicateIssues = (diagram: Diagram): readonly Issue[] => {
  const items = [...diagram.nodes.map(({ id }, index) => ({ id, path: ['nodes', index, 'id'] })), ...groupsOf(diagram).map(({ id }, index) => ({ id, path: ['groups', index, 'id'] }))];
  const first = new Map(items.toReversed().map(({ id, path }) => [id, path]));
  return items.filter(({ id, path }) => first.get(id) !== path).map(({ id, path }) => ({ path, message: `id "${id}" is used twice` }));
};

const referenceIssues = (diagram: Diagram): readonly Issue[] => {
  const { nodes, edges } = diagram;
  const groups = groupsOf(diagram);
  const nodeIDs = new Set(nodes.map(({ id }) => id));
  const groupIDs = new Set(groups.map(({ id }) => id));
  const endIssues = edges.flatMap((line, index) =>
    (['from', 'to'] as const)
      .filter((end) => !nodeIDs.has(line[end]))
      .map((end) => ({ path: ['edges', index, end], message: groupIDs.has(line[end]) ? `"${line[end]}" is a group; connect nodes` : `unknown node "${line[end]}"` })),
  );
  const holderIssues = (list: string, field: string, holders: readonly (string | undefined)[]): readonly Issue[] =>
    holders.flatMap((id, index) => (id === undefined || groupIDs.has(id) ? [] : [{ path: [list, index, field], message: `unknown group "${id}"` }]));
  return [
    ...endIssues,
    ...holderIssues(
      'nodes',
      'group',
      nodes.map((item) => item.group),
    ),
    ...holderIssues(
      'groups',
      'parent',
      groups.map((item) => item.parent),
    ),
  ];
};

/** The group `id` and those around it, innermost first; a cycle stops at the first group seen again. */
const chainOf = (id: string | undefined, byID: ReadonlyMap<string | undefined, Group>, seen: readonly string[] = []): { readonly ids: readonly string[]; readonly cyclic: boolean } => {
  const found = byID.get(id);
  if (found === undefined) return { ids: seen, cyclic: false };
  return seen.includes(found.id) ? { ids: seen, cyclic: true } : chainOf(found.parent, byID, [...seen, found.id]);
};

const nestingIssues = (diagram: Diagram): readonly Issue[] => {
  const groups = groupsOf(diagram);
  const byID = new Map<string | undefined, Group>(groups.map((item) => [item.id, item]));
  const chains = groups.map(({ id }) => ({ id, ...chainOf(id, byID) }));
  const cycle = chains.findIndex(({ cyclic }) => cyclic);
  if (cycle >= 0) return [{ path: ['groups', cycle, 'parent'], message: 'groups must not contain each other in a cycle' }];
  const filled = new Set(diagram.nodes.flatMap((item) => chainOf(item.group, byID).ids));
  return chains.flatMap(({ id, ids }, index) => [
    ...(ids.length > groupDepth ? [{ path: ['groups', index, 'parent'], message: `groups nest at most ${groupDepth} deep` }] : []),
    ...(filled.has(id) ? [] : [{ path: ['groups', index], message: 'a group needs at least one node' }]),
  ]);
};

// Zod skips this for a diagram with too many nodes, lines or groups, so walking the groups stays cheap.
const props = shape.superRefine((diagram, context) => {
  for (const { path, message } of [...duplicateIssues(diagram), ...referenceIssues(diagram), ...nestingIssues(diagram)]) {
    context.addIssue({ code: 'custom', path: [...path], message });
  }
});

const ARROW_MARK = { end: '→', both: '↔', none: '—' } as const;

const edgeTexts = ({ nodes, edges }: Diagram): readonly string[] => {
  const labels = new Map(nodes.map((item) => [item.id, item.label]));
  return edges
    .slice(0, LISTED_EDGES)
    .map(({ from, to, label: text, arrow = 'end' }) => `${labels.get(from) ?? from} ${ARROW_MARK[arrow]}${text === undefined ? '' : `(${text})`} ${labels.get(to) ?? to}`);
};

export const diagramKind = defineUIKind({
  type: 'Diagram',
  props,
  description:
    'Flow or architecture diagram: named nodes (shape box, round for start or end, decision, database, queue, person, external), lines between them, and optional groups that frame nodes and may nest. Lines join node ids, never a group id. direction is down (default) or right. Use Line or Bar for numbers.',
  markdownOf: () => '',
  acceptsChildren: false,
  drawnValues: (diagram) => (diagram.nodes.length + diagram.edges.length + groupsOf(diagram).length) * VALUES_PER_DIAGRAM_ITEM,
  summarize: (diagram) => {
    const { title, nodes, edges } = diagram;
    const head = `Diagram「${title}」${nodes.length} ノード, ${edges.length} 線`;
    if (edges.length === 0) return head;
    const rest = edges.length > LISTED_EDGES ? [`ほか ${edges.length - LISTED_EDGES} 線`] : [];
    return `${head}: ${[...edgeTexts(diagram), ...rest].join('; ')}`;
  },
  example: {
    root: 'diagram',
    elements: {
      diagram: exampleElement(props, 'Diagram', {
        title: '構成',
        nodes: [
          { id: 'bot', label: 'bot' },
          { id: 'worker', label: 'Worker', group: 'cloudflare' },
          { id: 'd1', label: 'D1', shape: 'database', group: 'cloudflare' },
        ],
        groups: [{ id: 'cloudflare', label: 'Cloudflare' }],
        edges: [
          { from: 'bot', to: 'worker', label: 'MCP' },
          { from: 'worker', to: 'd1' },
        ],
      }),
    },
  },
});
