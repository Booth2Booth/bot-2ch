import { z } from 'zod';
import { defineRuleKind } from '../define-rule-kind';

export const replyRule = defineRuleKind({
  type: 'reply',
  props: z.strictObject({ mode: z.enum(['required', 'forbidden']) }),
  description: 'The post replies to another post with `>>N` (`required`), or never does (`forbidden`).',
  example: { mode: 'forbidden' },
  label: ({ mode }) => ({ name: '返信', value: mode === 'required' ? '必須' : '禁止' }),
  check: ({ mode }) => ({
    met: ({ replyTo }) => replyTo.length > 0 === (mode === 'required'),
    requirement: mode === 'required' ? 'a reply to a post of this thread, as `>>N`' : 'no `>>N`: posts here do not reply to each other',
  }),
});
