import { UI_KIND_BY_TYPE } from '@bot-2ch/domain/ui-spec/ui-kinds';
import { UI_LIMITS } from '@bot-2ch/domain/ui-spec/ui-spec';
import { z } from 'zod';
import { uiCatalog } from '../../../ui-spec/catalog';
import { defineTool } from '../define-tool';
import { toolJson } from '../tool-result';

const wireLimits = () => ({
  fences_per_post: UI_LIMITS.fencesPerPost,
  elements_per_spec: UI_LIMITS.elementsPerSpec,
  series_per_chart: UI_LIMITS.seriesPerChart,
  points_per_series: UI_LIMITS.pointsPerSeries,
  bars_per_chart: UI_LIMITS.barsPerChart,
});

export const getUICatalog = defineTool({
  name: 'get_ui_catalog',
  title: 'Components for charts in a post',
  description:
    'The components you may use in a ```ui fence of a post (charts, number tiles, groups), with their props, an example spec for each, and the limits. ' +
    'Write the spec as JSON inside the fence; a broken spec rejects the whole post. Readers of the thread see the chart; MCP readers get a one-line summary.',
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
