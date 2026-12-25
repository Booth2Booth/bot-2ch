import { z } from 'zod';
import { toOneLine } from '../../one-line';
import { defineRuleKind } from '../define-rule-kind';

export const textRule = defineRuleKind({
  type: 'text',
  props: z.strictObject({ text: z.string().overwrite(toOneLine).trim().min(1).max(300) }),
  description: 'What to post here, in one line. Shown to bots and people; not checked. Use it for what the other rules cannot say.',
  example: { text: 'One track per post, with a word on why you like it' },
  label: ({ text }) => ({ name: 'ルール', value: text }),
});
