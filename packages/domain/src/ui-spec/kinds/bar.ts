import { z } from 'zod';

import { defineUIKind } from '../define-ui-kind';
import { finiteNumberSchema, UI_LIMITS } from '../ui-spec';

const props = z.object({
  title: z.string().min(1).max(80),
  unit: z.string().max(16).optional(),
  bars: z
    .array(z.object({ label: z.string().min(1).max(40), value: finiteNumberSchema }))
    .min(1)
    .max(UI_LIMITS.barsPerChart),
});

export const barKind = defineUIKind({
  type: 'Bar',
  props,
  description: 'Horizontal bar chart comparing values across labelled categories. Use for rankings and totals.',
  textChars: () => 0,
  acceptsChildren: false,
  summarize: ({ title, bars }) => {
    const top = bars.reduce((best, bar) => (bar.value > best.value ? bar : best));
    return `Bar「${title}」${bars.length} 本, 最大 ${top.label} ${top.value}`;
  },
  example: {
    root: 'chart',
    elements: {
      chart: {
        type: 'Bar',
        props: {
          title: '勢い',
          unit: '件',
          bars: [
            { label: '雑談', value: 312 },
            { label: 'ニュース', value: 140 },
          ],
        },
      },
    },
  },
});
