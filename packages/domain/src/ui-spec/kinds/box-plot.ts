import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';
import { finiteNumberSchema, UI_LIMITS } from '../ui-spec';

const box = z.object({
  label: z.string().min(1).max(40),
  min: finiteNumberSchema,
  q1: finiteNumberSchema,
  median: finiteNumberSchema,
  q3: finiteNumberSchema,
  max: finiteNumberSchema,
  outliers: z.array(finiteNumberSchema).max(UI_LIMITS.outliersPerBox).optional(),
});

type Box = z.output<typeof box>;

const isUnordered = ({ min, q1, median, q3, max }: Box): boolean => min > q1 || q1 > median || median > q3 || q3 > max;
const hasOutlierWithinWhiskers = ({ min, max, outliers }: Box): boolean => outliers?.some((value) => value >= min && value <= max) ?? false;

const props = z
  .object({
    title: z.string().min(1).max(80),
    unit: z.string().min(1).max(16).optional(),
    boxes: z.array(box).min(1).max(UI_LIMITS.barsPerChart),
  })
  .superRefine(({ boxes }, context) => {
    for (const [index, one] of boxes.entries()) {
      if (isUnordered(one)) context.addIssue({ code: 'custom', path: ['boxes', index], message: 'must satisfy min <= q1 <= median <= q3 <= max' });
      if (hasOutlierWithinWhiskers(one)) context.addIssue({ code: 'custom', path: ['boxes', index, 'outliers'], message: 'must be below min or above max' });
    }
  });

export const boxPlotKind = defineUIKind({
  type: 'BoxPlot',
  props,
  description:
    'Horizontal box plots of five-number summaries, one box per label. Use to compare distributions. Compute min, q1, median, q3 and max yourself; the whiskers end at min and max, so put values beyond them in outliers. If a whisker would end inside the box, use q1 or q3 for it.',
  markdownOf: () => '',
  acceptsChildren: false,
  drawnValues: ({ boxes }) => boxes.reduce((sum, { outliers = [] }) => sum + 5 + outliers.length, 0),
  summarize: ({ title, boxes }) => {
    const top = boxes.reduce((best, one) => (one.median > best.median ? one : best));
    return `BoxPlot「${title}」${boxes.length} 箱, 中央値の最大 ${top.label} ${top.median}`;
  },
  example: {
    root: 'chart',
    elements: {
      chart: exampleElement(props, 'BoxPlot', {
        title: '追加した行数',
        unit: '行',
        boxes: [
          { label: 'feat', min: 3, q1: 124, median: 320, q3: 631, max: 1390, outliers: [2100, 3400] },
          { label: 'fix', min: 1, q1: 31, median: 66, q3: 130, max: 278 },
        ],
      }),
    },
  },
});
