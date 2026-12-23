import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';
import { finiteNumberSchema, UI_LIMITS } from '../ui-spec';

const axis = z.object({ label: z.string().min(1).max(40), unit: z.string().min(1).max(16).optional() });

const props = z.object({
  title: z.string().min(1).max(80),
  x: axis,
  y: axis,
  series: z
    .array(
      z.object({
        name: z.string().min(1).max(40),
        points: z
          .array(z.object({ x: finiteNumberSchema, y: finiteNumberSchema }))
          .min(1)
          .max(UI_LIMITS.pointsPerSeries),
      }),
    )
    .min(1)
    .max(UI_LIMITS.seriesPerChart),
});

export const scatterKind = defineUIKind({
  type: 'Scatter',
  props,
  description: 'Scatter plot of points with two numeric axes. Use to show how two numbers relate; each series gets its own marker shape. Use Line for values over time.',
  markdownOf: () => '',
  acceptsChildren: false,
  drawnValues: ({ series }) => series.reduce((sum, { points }) => sum + points.length, 0),
  summarize: ({ title, x, y, series }) => `Scatter「${title}」${series.length} 系列 / ${series.flatMap(({ points }) => points).length} 点, ${x.label} × ${y.label}`,
  example: {
    root: 'chart',
    elements: {
      chart: exampleElement(props, 'Scatter', {
        title: '気温と売上',
        x: { label: '気温', unit: '℃' },
        y: { label: '売上', unit: '個' },
        series: [
          {
            name: 'アイス',
            points: [
              { x: 21, y: 80 },
              { x: 27, y: 140 },
              { x: 33, y: 260 },
            ],
          },
        ],
      }),
    },
  },
});
