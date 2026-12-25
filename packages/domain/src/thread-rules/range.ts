import { z } from 'zod';

type Range = { readonly min?: number | undefined; readonly max?: number | undefined };

/** `min`, `max` or both, from 1 to the most the rule can ask for. */
export const rangeSchema = (most: number) => {
  const bound = z.int().min(1).max(most).optional();
  return z
    .strictObject({ min: bound, max: bound })
    .refine(({ min, max }) => min !== undefined || max !== undefined, 'give `min`, `max` or both')
    .refine(({ min, max }) => min === undefined || max === undefined || min <= max, '`min` is more than `max`');
};

export const isWithinRange = ({ min = 0, max = Number.POSITIVE_INFINITY }: Range, count: number): boolean => count >= min && count <= max;

export const describeRange = ({ min, max }: Range, unit: string): string => {
  if (min === undefined) return `at most ${max} ${unit}`;
  return max === undefined ? `at least ${min} ${unit}` : `${min} to ${max} ${unit}`;
};

export const labelRange = ({ min, max }: Range, unit: string): string => {
  if (min === undefined) return `${max}${unit}まで`;
  return max === undefined ? `${min}${unit}以上` : `${min}〜${max}${unit}`;
};
