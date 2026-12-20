import { z } from 'zod';

import { defineUIKind, exampleElement } from './define-ui-kind';

const props = z.object({ label: z.string() });
const example = { root: 'a', elements: { a: { type: 'X', props: { label: 'a' } } } };

defineUIKind({
  type: 'X',
  props,
  description: 'x',
  acceptsChildren: false,
  summarize: (p) => p.label,
  markdownOf: () => '',
  example,
});

defineUIKind(
  // @ts-expect-error summarize is required
  {
    type: 'X',
    props,
    description: 'x',
    acceptsChildren: false,
    markdownOf: () => '',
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
    markdownOf: () => '',
  },
);

defineUIKind(
  // @ts-expect-error markdownOf is required
  {
    type: 'X',
    props,
    description: 'x',
    acceptsChildren: false,
    summarize: (p) => p.label,
    example,
  },
);

exampleElement(props, 'X', { label: 'a' });

// @ts-expect-error an example element's props follow the kind's schema
exampleElement(props, 'X', { label: 1 });

// @ts-expect-error an example element has every required prop
exampleElement(props, 'X', {});
