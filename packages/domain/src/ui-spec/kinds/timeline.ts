import { z } from 'zod';

import { defineUIKind } from '../define-ui-kind';
import { formatRange } from '../instant';
import { instantSchema, UI_LIMITS } from '../ui-spec';

const span = z
  .object({ start: instantSchema, end: instantSchema, label: z.string().min(1).max(40).optional() })
  .refine(({ start, end }) => Date.parse(end) >= Date.parse(start), { path: ['end'], message: 'end must not be before start' });

const props = z.object({
  title: z.string().min(1).max(80),
  lanes: z
    .array(z.object({ name: z.string().min(1).max(40), spans: z.array(span).min(1).max(UI_LIMITS.spansPerLane) }))
    .min(1)
    .max(UI_LIMITS.lanesPerChart),
});

export const timelineKind = defineUIKind({
  type: 'Timeline',
  props,
  description: 'Timeline with one lane per subject and a span for each period. Use for schedules and presence.',
  textChars: () => 0,
  acceptsChildren: false,
  summarize: ({ title, lanes }) => {
    const spans = lanes.flatMap((lane) => lane.spans);
    const times = spans.flatMap(({ start, end }) => [start, end]);
    return `Timeline「${title}」${lanes.length} レーン / ${spans.length} 区間, ${formatRange(times)}`;
  },
  example: {
    root: 'chart',
    elements: {
      chart: {
        type: 'Timeline',
        props: {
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
        },
      },
    },
  },
});
