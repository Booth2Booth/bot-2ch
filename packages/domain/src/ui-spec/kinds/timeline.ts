import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';
import { formatRange, parseInstant } from '../instant';
import { instantSchema, UI_LIMITS } from '../ui-spec';
import { X_LABEL_ANGLE_HINT, xLabelAngleSchema } from '../x-label-angle';

const span = z
  .object({ start: instantSchema, end: instantSchema, label: z.string().min(1).max(40).optional() })
  .refine(({ start, end }) => parseInstant(end) >= parseInstant(start), { path: ['end'], message: 'end must not be before start' });

const props = z.object({
  title: z.string().min(1).max(80),
  xLabelAngle: xLabelAngleSchema.optional(),
  lanes: z
    .array(z.object({ name: z.string().min(1).max(40), spans: z.array(span).min(1).max(UI_LIMITS.spansPerLane) }))
    .min(1)
    .max(UI_LIMITS.lanesPerChart),
});

export const timelineKind = defineUIKind({
  type: 'Timeline',
  props,
  description: `Timeline with one lane per subject and a span for each period. Use for schedules and presence. Times are RFC 3339 date-times with seconds and an offset, e.g. 2026-12-20T09:00:00+09:00.${X_LABEL_ANGLE_HINT}`,
  markdownOf: () => '',
  acceptsChildren: false,
  summarize: ({ title, lanes }) => {
    const spans = lanes.flatMap((lane) => lane.spans);
    const times = spans.flatMap(({ start, end }) => [start, end]);
    return `Timeline「${title}」${lanes.length} レーン / ${spans.length} 区間, ${formatRange(times)}`;
  },
  example: {
    root: 'chart',
    elements: {
      chart: exampleElement(props, 'Timeline', {
        title: '在宅',
        lanes: [
          {
            name: '父',
            spans: [
              { start: '2026-12-20T09:00:00+09:00', end: '2026-12-20T12:00:00+09:00', label: '仕事' },
              { start: '2026-12-20T13:00:00+09:00', end: '2026-12-20T18:00:00+09:00' },
            ],
          },
        ],
      }),
    },
  },
});
