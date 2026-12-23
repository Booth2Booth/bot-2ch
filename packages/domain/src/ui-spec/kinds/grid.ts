import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';

const props = z.object({ columns: z.union([z.literal(2), z.literal(3), z.literal(4)]) });

export const gridKind = defineUIKind({
  type: 'Grid',
  props,
  description: 'Lays out its children in 2, 3 or 4 equal columns, row by row; narrow screens get fewer columns. Use 2 for charts, up to 4 for tiles. Panel, Tabs and Grid nest at most 3 deep.',
  markdownOf: () => '',
  acceptsChildren: true,
  countsAsLayout: true,
  summarize: (_props, children) => children.join('; '),
  example: {
    root: 'grid',
    elements: {
      grid: exampleElement(props, 'Grid', { columns: 2 }, ['today', 'week']),
      today: { type: 'Stat', props: { label: '今日のレス', value: 312, unit: '件' } },
      week: { type: 'Stat', props: { label: '今週のレス', value: 1840, unit: '件' } },
    },
  },
});
