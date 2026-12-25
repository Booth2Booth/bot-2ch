import { defineRuleKind } from '../define-rule-kind';
import { describeRange, isWithinRange, labelRange, rangeSchema } from '../range';

const countLines = (text: string): number => text.split(/[\r\n]/).filter((line) => line.trim() !== '').length;

export const linesRule = defineRuleKind({
  type: 'lines',
  props: rangeSchema(500),
  description: 'The body has this many lines. Empty lines do not count.',
  example: { max: 1 },
  label: (range) => ({ name: '行数', value: labelRange(range, '行') }),
  check: (range) => ({
    met: ({ text }) => isWithinRange(range, countLines(text)),
    requirement: `${describeRange(range, 'lines')}, not counting empty ones`,
    got: ({ text }) => `${countLines(text)} lines`,
  }),
});
