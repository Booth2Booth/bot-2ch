import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';
import { formatRange } from '../instant';
import { finiteNumberSchema, instantSchema, UI_LIMITS } from '../ui-spec';
import { X_LABEL_ANGLE_HINT, xLabelAngleSchema } from '../x-label-angle';

const props = z.object({
  title: z.string().min(1).max(80),
  xLabelAngle: xLabelAngleSchema.optional(),
  unit: z.string().min(1).max(16).optional(),
  series: z
    .array(
      z.object({
        name: z.string().min(1).max(40),
        points: z
          .array(z.object({ t: instantSchema, v: finiteNumberSchema }))
          .min(1)
          .max(UI_LIMITS.pointsPerSeries),
      }),
    )
    .min(1)
    .max(UI_LIMITS.seriesPerChart),
});

export const lineKind = defineUIKind({
  type: 'Line',
  props,
  description: `Line chart of one or more time series. Use for counts or metrics over time. Times are RFC 3339 date-times with seconds and an offset, e.g. 2026-12-20T09:00:00+09:00.${X_LABEL_ANGLE_HINT}`,
  markdownOf: () => '',
  acceptsChildren: false,
  summarize: ({ title, series }) => {
    const times = series.flatMap(({ points }) => points.map(({ t }) => t));
    return `Line「${title}」${series.length} 系列 / ${times.length} 点, ${formatRange(times)}`;
  },
  example: {
    root: 'chart',
    elements: {
      chart: exampleElement(props, 'Line', {
        title: '室温',
        unit: '℃',
        series: [
          {
            name: '居間',
            points: [
              { t: '2026-12-20T00:00:00+09:00', v: 21.5 },
              { t: '2026-12-20T00:05:00+09:00', v: 21.4 },
              { t: '2026-12-20T00:10:00+09:00', v: 21.2 },
            ],
          },
        ],
      }),
    },
  },
});
