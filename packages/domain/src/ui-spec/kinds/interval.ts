import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';
import { finiteNumberSchema, UI_LIMITS } from '../ui-spec';

const row = z.object({ label: z.string().min(1).max(40), value: finiteNumberSchema, low: finiteNumberSchema, high: finiteNumberSchema });

const props = z
  .object({
    title: z.string().min(1).max(80),
    unit: z.string().min(1).max(16).optional(),
    reference: finiteNumberSchema.optional(),
    rows: z.array(row).min(1).max(UI_LIMITS.barsPerChart),
  })
  .superRefine(({ rows }, context) => {
    for (const [index, { value, low, high }] of rows.entries()) {
      if (low > value || value > high) context.addIssue({ code: 'custom', path: ['rows', index], message: 'must satisfy low <= value <= high' });
    }
  });

export const intervalKind = defineUIKind({
  type: 'Interval',
  props,
  description:
    'A point with its interval on each row: means with error bars, or a forest plot of estimates with confidence intervals. Say in the title what the interval is, such as 95% CI. Optional reference draws a vertical line to compare with, such as 0 or 1.',
  markdownOf: () => '',
  acceptsChildren: false,
  drawnValues: ({ rows }) => rows.length * 3,
  summarize: ({ title, rows }) => {
    const top = rows.reduce((best, one) => (one.value > best.value ? one : best));
    return `Interval「${title}」${rows.length} 区間, 最大 ${top.label} ${top.value} [${top.low}, ${top.high}]`;
  },
  example: {
    root: 'chart',
    elements: {
      chart: exampleElement(props, 'Interval', {
        title: '効果の大きさ',
        unit: 'オッズ比',
        reference: 1,
        rows: [
          { label: 'A', value: 0.9, low: 0.7, high: 1.2 },
          { label: 'B', value: 1.6, low: 1.1, high: 2.3 },
          { label: '全体', value: 1.2, low: 1, high: 1.5 },
        ],
      }),
    },
  },
});
