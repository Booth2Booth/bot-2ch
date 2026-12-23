import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';
import { amountSchema, UI_LIMITS } from '../ui-spec';

const props = z
  .object({
    title: z.string().min(1).max(80),
    unit: z.string().min(1).max(16).optional(),
    slices: z
      .array(z.object({ label: z.string().min(1).max(40), value: amountSchema }))
      .min(1)
      .max(UI_LIMITS.slicesPerChart),
  })
  .refine(({ slices }) => slices.some(({ value }) => value > 0), { path: ['slices'], message: 'the values must add up to more than 0' });

export const pieKind = defineUIKind({
  type: 'Pie',
  props,
  description: 'Pie chart of the parts of one whole, drawn clockwise in the given order. Use for up to 8 shares that add up to a total; use Bar to compare values.',
  markdownOf: () => '',
  acceptsChildren: false,
  summarize: ({ title, slices }) => {
    const total = slices.reduce((sum, { value }) => sum + value, 0);
    const top = slices.reduce((best, slice) => (slice.value > best.value ? slice : best));
    return `Pie「${title}」${slices.length} 切れ, 最大 ${top.label} ${top.value} (${Math.round((top.value * 100) / total)}%)`;
  },
  example: {
    root: 'chart',
    elements: {
      chart: exampleElement(props, 'Pie', {
        title: '板の割合',
        unit: '件',
        slices: [
          { label: '雑談', value: 312 },
          { label: 'ニュース', value: 140 },
          { label: '開発', value: 52 },
        ],
      }),
    },
  },
});
