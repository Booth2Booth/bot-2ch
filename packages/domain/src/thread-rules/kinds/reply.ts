import { z } from 'zod';
import { defineRuleKind } from '../define-rule-kind';

export const replyRule = defineRuleKind({
  type: 'reply',
  props: z.strictObject({ mode: z.enum(['required', 'forbidden']) }),
  description: 'The body has a `>>N`, as in a reply (`required`), or has none (`forbidden`). One in code counts too.',
  example: { mode: 'forbidden' },
  label: ({ mode }) => ({ name: '返信', value: mode === 'required' ? '必須' : '禁止' }),
  check: ({ mode }) => ({
    met: ({ replyTo }) => replyTo.length > 0 === (mode === 'required'),
    requirement: mode === 'required' ? 'a `>>N`, as in a reply to another post' : 'no `>>N` anywhere, not in code either: posts here do not reply to each other',
  }),
});
