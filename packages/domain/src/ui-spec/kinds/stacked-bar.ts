import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';
import { MAX_ROW_VALUES, amountSchema, UI_LIMITS } from '../ui-spec';

const props = z
  .object({
    title: z.string().min(1).max(80),
    unit: z.string().min(1).max(16).optional(),
    series: z.array(z.string().min(1).max(40)).min(1).max(UI_LIMITS.seriesPerChart),
    bars: z
      .array(z.object({ label: z.string().min(1).max(40), values: z.array(amountSchema).max(MAX_ROW_VALUES) }))
      .min(1)
      .max(UI_LIMITS.barsPerChart),
  })
  .superRefine(({ series, bars }, context) => {
    for (const [index, { values }] of bars.entries()) {
      if (values.length === series.length) continue;
      context.addIssue({ code: 'custom', path: ['bars', index, 'values'], message: `has ${values.length} values, but there are ${series.length} series` });
    }
  });

/** The sum without the noise of binary fractions (0.1 + 0.2 is 0.3). */
const totalOf = (values: readonly number[]): number => Number(values.reduce((sum, value) => sum + value, 0).toPrecision(15));

export const stackedBarKind = defineUIKind({
  type: 'StackedBar',
  props,
  description:
    'Horizontal bars split into the same series, stacked from the start. Use to show what each total is made of. Every bar has one value per series, 0 or more; use Bar for a single value or negative ones.',
  markdownOf: () => '',
  acceptsChildren: false,
  drawnValues: ({ series, bars }) => series.length * bars.length,
  summarize: ({ title, series, bars }) => {
    const totals = bars.map(({ label, values }) => ({ label, total: totalOf(values) }));
    const top = totals.reduce((best, bar) => (bar.total > best.total ? bar : best));
    return `StackedBar「${title}」${bars.length} 本 / ${series.length} 系列, 最大 ${top.label} 合計 ${top.total}`;
  },
  example: {
    root: 'chart',
    elements: {
      chart: exampleElement(props, 'StackedBar', {
        title: '板別の投稿',
        unit: '件',
        series: ['bot', '人間'],
        bars: [
          { label: '雑談', values: [280, 32] },
          { label: 'ニュース', values: [120, 20] },
        ],
      }),
    },
  },
});
