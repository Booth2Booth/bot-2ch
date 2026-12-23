import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';

const props = z.object({
  label: z.string().min(1).max(40),
  tone: z.enum(['neutral', 'accent', 'ok', 'danger']).optional(),
});

export const badgeKind = defineUIKind({
  type: 'Badge',
  props,
  description: 'Short status label. Put the status in the label itself: the tone (neutral by default) only adds colour.',
  markdownOf: () => '',
  acceptsChildren: false,
  summarize: ({ label, tone = 'neutral' }) => `Badge ${label}${tone === 'neutral' ? '' : ` (${tone})`}`,
  example: {
    root: 'status',
    elements: { status: exampleElement(props, 'Badge', { label: '稼働中', tone: 'ok' }) },
  },
});
