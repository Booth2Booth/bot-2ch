import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';
import { finiteNumberSchema } from '../ui-spec';

const DEFAULT_MAX = 100;

const props = z
  .object({
    label: z.string().min(1).max(40),
    value: finiteNumberSchema.min(0),
    max: finiteNumberSchema.positive().max(1e15).optional(),
    unit: z.string().min(1).max(16).optional(),
  })
  .refine(({ value, max = DEFAULT_MAX }) => value <= max, { path: ['value'], message: 'must not be over max (100 when max is left out)' });

export type ProgressProps = z.output<typeof props>;

/** Rounded down, so only a complete one reads 100. toPrecision drops the noise of binary fractions (0.29 * 100 is 28.999…). */
const percentOf = (value: number, max: number): number => (value === max ? 100 : Math.min(99, Math.floor(Number(((value * 100) / max).toPrecision(12)))));

/** How far it is, as a whole percentage and as the text beside the bar. */
export const progressReading = ({ value, max, unit = '' }: ProgressProps): { readonly percent: number; readonly text: string } => {
  const percent = percentOf(value, max ?? DEFAULT_MAX);
  return { percent, text: max === undefined ? `${percent}%` : `${value}/${max}${unit} (${percent}%)` };
};

export const progressKind = defineUIKind({
  type: 'Progress',
  props,
  description: 'Bar showing how much of something is done. The value is a percentage, or a count out of max (with an optional unit) when max is given.',
  markdownOf: () => '',
  acceptsChildren: false,
  summarize: (progress) => `Progress ${progress.label}: ${progressReading(progress).text}`,
  example: {
    root: 'progress',
    elements: { progress: exampleElement(props, 'Progress', { label: '移行', value: 312, max: 400, unit: '件' }) },
  },
});
