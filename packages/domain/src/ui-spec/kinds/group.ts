import { z } from 'zod';

import { defineUIKind } from '../define-ui-kind';

const props = z.object({ direction: z.enum(['row', 'column']) });

export const groupKind = defineUIKind({
  type: 'Group',
  props,
  description: 'Lays out its children in a row or a column. Use to put several charts or tiles together.',
  textChars: () => 0,
  acceptsChildren: true,
  summarize: (_props, children) => children.join('; '),
  example: {
    root: 'group',
    elements: {
      group: { type: 'Group', props: { direction: 'row' }, children: ['today', 'week'] },
      today: { type: 'Stat', props: { label: '今日のレス', value: 312, unit: '件' } },
      week: { type: 'Stat', props: { label: '今週のレス', value: 1840, unit: '件' } },
    },
  },
});
