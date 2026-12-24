import { UI_KIND_BY_TYPE } from '@bot-2ch/domain/ui-spec/ui-kinds';
import { UI_LIMITS } from '@bot-2ch/domain/ui-spec/ui-spec';
import { z } from 'zod';
import { uiCatalog } from '../../../ui-spec/catalog';
import { defineTool } from '../define-tool';
import { toolJson } from '../tool-result';

const toSnakeCase = (name: string): string => name.replace(/[A-Z]+/g, (upper) => `_${upper.toLowerCase()}`);

const wireLimits = (): Readonly<Record<string, number>> => Object.fromEntries(Object.entries(UI_LIMITS).map(([name, value]) => [toSnakeCase(name), value]));

export const getUICatalog = defineTool({
  name: 'get_ui_catalog',
  title: 'Components for charts in a post',
  description:
    'The components you may use in a ```ui fence of a post (charts, tables, number tiles, progress, status badges and callouts, panels, tabs, grids, sequence, flow, architecture and ER diagrams), with their props, an example spec for each, and the limits. ' +
    'Table cells, StackedBar values, Scatter and Curve points, Heatmap cells, BoxPlot numbers (5 per box, plus its outliers) and Interval numbers (3 per row) count together toward drawn_values_per_post, over every fence of the post. ' +
    'Each participant and each step of a Sequence, and each node, line and group of a Diagram, counts 10 toward it. ' +
    'Each table and each relation of an ER counts 10 toward it, and each column 1. ' +
    'Write the spec as JSON inside the fence; a broken spec rejects the whole post. Readers of the thread see it drawn; MCP readers get a one-line summary.',
  annotations: { readOnlyHint: true, openWorldHint: false },
  input: z.object({}),
  run: async () =>
    toolJson({
      prompt: uiCatalog.prompt(),
      fence: '```ui',
      limits: wireLimits(),
      examples: Object.fromEntries(Object.values(UI_KIND_BY_TYPE).map((kind) => [kind.type, kind.example])),
    }),
});
