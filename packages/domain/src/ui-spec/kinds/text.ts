import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';

const props = z.object({ markdown: z.string().min(1).max(4000) });

const SUMMARY_CHARS = 200;

const shorten = (text: string): string => {
  const chars = Array.from(text);
  return chars.length > SUMMARY_CHARS ? `${chars.slice(0, SUMMARY_CHARS).join('')}…` : text;
};

export const textKind = defineUIKind({
  type: 'Text',
  props,
  description: 'Markdown prose. Use inside a Disclosure (or a Group) to put text next to charts.',
  acceptsChildren: false,
  markdownOf: ({ markdown }) => markdown,
  summarize: ({ markdown }) => shorten(markdown.replace(/\s+/g, ' ').trim()),
  example: {
    root: 'notes',
    elements: { notes: exampleElement(props, 'Text', { markdown: '9時に起床。\n12時に昼食。' }) },
  },
});
