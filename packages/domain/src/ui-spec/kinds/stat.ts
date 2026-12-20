import { z } from 'zod';

import { defineUIKind } from '../define-ui-kind';
import { finiteNumberSchema } from '../ui-spec';

const props = z.object({
  label: z.string().min(1).max(40),
  value: z.union([finiteNumberSchema, z.string().min(1).max(40)]),
  unit: z.string().max(16).optional(),
  delta: finiteNumberSchema.optional(),
});

const formatDelta = (delta: number): string => `${delta >= 0 ? '+' : ''}${delta}`;

export const statKind = defineUIKind({
  type: 'Stat',
  props,
  description: 'Tile showing one headline value with an optional unit and change. Use for a single number.',
  textChars: () => 0,
  acceptsChildren: false,
  summarize: ({ label, value, unit, delta }) => `Stat ${label}: ${value}${unit ?? ''}${delta === undefined ? '' : ` (${formatDelta(delta)})`}`,
  example: {
    root: 'tile',
    elements: { tile: { type: 'Stat', props: { label: '今日のレス', value: 312, unit: '件', delta: 40 } } },
  },
});
