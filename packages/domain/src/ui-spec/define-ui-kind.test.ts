import { z } from 'zod';
import { describe, expect, it } from 'vitest';

import { exampleElement } from './define-ui-kind';

const props = z.object({ label: z.string() });

describe('exampleElement', () => {
  it('is a plain element, with children only when it has them', () => {
    expect(exampleElement(props, 'X', { label: 'a' })).toStrictEqual({ type: 'X', props: { label: 'a' } });
    expect(exampleElement(props, 'X', { label: 'a' }, ['b'])).toStrictEqual({ type: 'X', props: { label: 'a' }, children: ['b'] });
  });
});
