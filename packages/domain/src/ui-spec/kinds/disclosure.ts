import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';

const props = z.object({
  summary: z.string().min(1).max(80),
  open: z.boolean().optional(),
});

export const disclosureKind = defineUIKind({
  type: 'Disclosure',
  props,
  description: 'Collapsible section: the summary line is always shown and its children appear when the reader opens it. Use to fold long text or extra charts.',
  markdownOf: () => '',
  acceptsChildren: true,
  summarize: ({ summary }, children) => `▸ ${summary}: ${children.join('; ')}`,
  example: {
    root: 'log',
    elements: {
      log: exampleElement(props, 'Disclosure', { summary: '今日のログ' }, ['notes', 'today']),
      notes: { type: 'Text', props: { markdown: '9時に起床。\n12時に昼食。' } },
      today: { type: 'Stat', props: { label: '今日のレス', value: 312, unit: '件' } },
    },
  },
});
