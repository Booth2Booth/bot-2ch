import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';
import { finiteNumberSchema, UI_LIMITS } from '../ui-spec';

const axis = z.object({ label: z.string().min(1).max(40), unit: z.string().min(1).max(16).optional() });
const point = z.object({ x: finiteNumberSchema, y: finiteNumberSchema, low: finiteNumberSchema.optional(), high: finiteNumberSchema.optional() });
const series = z.object({
  name: z.string().min(1).max(40),
  line: z.enum(['linear', 'step']).optional(),
  points: z.array(point).min(1).max(UI_LIMITS.pointsPerSeries),
});

type Point = z.output<typeof point>;

const hasBandEnd = ({ low, high }: Point): boolean => low !== undefined || high !== undefined;
const hasBand = ({ low, high }: Point): boolean => low !== undefined && high !== undefined;
const isHalfBanded = (points: readonly Point[]): boolean => points.some(hasBandEnd) && !points.every(hasBand);
const isOutsideBand = ({ y, low, high }: Point): boolean => low !== undefined && high !== undefined && (low > y || y > high);

const props = z
  .object({
    title: z.string().min(1).max(80),
    x: axis,
    y: axis,
    series: z.array(series).min(1).max(UI_LIMITS.seriesPerChart),
  })
  .superRefine((value, context) => {
    for (const [index, { points }] of value.series.entries()) {
      if (isHalfBanded(points)) context.addIssue({ code: 'custom', path: ['series', index, 'points'], message: 'give low and high on every point of a series, or on none' });
      for (const [at, one] of points.entries()) {
        if (isOutsideBand(one)) context.addIssue({ code: 'custom', path: ['series', index, 'points', at], message: 'must satisfy low <= y <= high' });
      }
    }
  });

const band = (x: number, y: number, low: number, high: number): Point => ({ x, y, low, high });

export const curveKind = defineUIKind({
  type: 'Curve',
  props,
  description:
    'Line chart with a numeric x axis, for learning curves, ROC or PR curves, and any y against x. Points are joined in the given order. Give low and high on every point of a series to draw an error band. Set line to "step" for survival curves and ECDFs. Use Line for values over time.',
  markdownOf: () => '',
  acceptsChildren: false,
  drawnValues: (value) => value.series.reduce((sum, { points }) => sum + points.length, 0),
  summarize: ({ title, x, y, series: lines }) => `Curve「${title}」${lines.length} 系列 / ${lines.flatMap(({ points }) => points).length} 点, ${x.label} × ${y.label}`,
  example: {
    root: 'chart',
    elements: {
      chart: exampleElement(props, 'Curve', {
        title: '学習曲線',
        x: { label: '学習データ', unit: '件' },
        y: { label: '正解率', unit: '%' },
        series: [
          { name: '学習', points: [band(100, 95, 93, 97), band(200, 92, 90, 94), band(400, 90, 89, 91)] },
          { name: '検証', points: [band(100, 60, 54, 66), band(200, 68, 64, 72), band(400, 74, 72, 76)] },
        ],
      }),
    },
  },
});
