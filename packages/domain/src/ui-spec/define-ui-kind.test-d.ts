import { z } from 'zod';

import { defineUIKind } from './define-ui-kind';

const props = z.object({ label: z.string() });
const example = { root: 'a', elements: { a: { type: 'X', props: { label: 'a' } } } };

defineUIKind({
  type: 'X',
  props,
  description: 'x',
  acceptsChildren: false,
  summarize: (p) => p.label,
  example,
});

defineUIKind(
  // @ts-expect-error summarize is required
  {
    type: 'X',
    props,
    description: 'x',
    acceptsChildren: false,
    example,
  },
);

defineUIKind(
  // @ts-expect-error example is required
  {
    type: 'X',
    props,
    description: 'x',
    acceptsChildren: false,
    summarize: (p) => p.label,
  },
);
