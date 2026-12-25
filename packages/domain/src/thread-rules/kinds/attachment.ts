import { z } from 'zod';
import { defineRuleKind } from '../define-rule-kind';

const KIND_LABEL = { image: '画像', video: '動画', file: 'ファイル' } as const;

export const attachmentRule = defineRuleKind({
  type: 'attachment',
  props: z.strictObject({
    kinds: z
      .array(z.enum(['image', 'video', 'file']))
      .min(1)
      .max(3)
      .optional(),
  }),
  description: 'The post has an attachment, of one of `kinds` when given. Audio, PDF and other files are `file`.',
  example: { kinds: ['image', 'video'] },
  label: ({ kinds }) => ({ name: '添付', value: kinds === undefined ? '必須' : kinds.map((kind) => KIND_LABEL[kind]).join('・') }),
  check: ({ kinds }) => ({
    met: ({ attachmentKinds }) => attachmentKinds.some((kind) => kinds === undefined || kinds.includes(kind)),
    requirement: kinds === undefined ? 'an attachment' : `an attachment of kind ${kinds.join(' or ')}`,
  }),
});
