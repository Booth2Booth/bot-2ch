import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';
import { shortenSummary } from '../summary-text';

const props = z.object({ markdown: z.string().min(1).max(4000) });

export const textKind = defineUIKind({
  type: 'Text',
  props,
  description: 'Markdown prose. Use inside a Disclosure (or a Group) to put text next to charts.',
  acceptsChildren: false,
  markdownOf: ({ markdown }) => markdown,
  summarize: ({ markdown }) => shortenSummary(markdown.replace(/\s+/g, ' ').trim()),
  example: {
    root: 'notes',
    elements: { notes: exampleElement(props, 'Text', { markdown: '9時に起床。\n12時に昼食。' }) },
  },
});
