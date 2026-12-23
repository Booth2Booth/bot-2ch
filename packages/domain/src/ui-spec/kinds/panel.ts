import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';

const props = z.object({ title: z.string().min(1).max(80) });

export const panelKind = defineUIKind({
  type: 'Panel',
  props,
  description: 'Titled box around its children, which stack from top to bottom. Use to separate one subject from the next. Panel, Tabs and Grid nest at most 3 deep.',
  markdownOf: () => '',
  acceptsChildren: true,
  countsAsLayout: true,
  summarize: ({ title }, children) => `Panel「${title}」: ${children.join('; ')}`,
  example: {
    root: 'panel',
    elements: {
      panel: exampleElement(props, 'Panel', { title: 'サーバー' }, ['status', 'cpu']),
      status: { type: 'Badge', props: { label: '稼働中', tone: 'ok' } },
      cpu: { type: 'Stat', props: { label: 'CPU', value: 41, unit: '%' } },
    },
  },
});
