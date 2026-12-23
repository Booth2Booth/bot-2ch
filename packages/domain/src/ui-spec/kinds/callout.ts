import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';
import { shortenSummary } from '../summary-text';

const props = z.object({
  tone: z.enum(['info', 'ok', 'danger']),
  title: z.string().min(1).max(80).optional(),
  text: z.string().min(1).max(1000),
});

export type CalloutTone = z.output<typeof props>['tone'];

/** The word a tone is read as, beside its colour. */
export const CALLOUT_TONE_WORD: Readonly<Record<CalloutTone, string>> = { info: '情報', ok: '完了', danger: '注意' };

export const calloutKind = defineUIKind({
  type: 'Callout',
  props,
  description: 'Boxed notice that must not be missed: info, ok (done) or danger (a warning or a failure). The text is plain, not Markdown.',
  markdownOf: () => '',
  acceptsChildren: false,
  summarize: ({ tone, title, text }) => `Callout ${CALLOUT_TONE_WORD[tone]}${title === undefined ? '' : `「${title}」`}: ${shortenSummary(text)}`,
  example: {
    root: 'notice',
    elements: { notice: exampleElement(props, 'Callout', { tone: 'danger', title: 'メンテナンス', text: '22時から30分止まります。' }) },
  },
});
