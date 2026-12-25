import { defineRuleKind } from '../define-rule-kind';
import { describeRange, isWithinRange, labelRange, rangeSchema } from '../range';

export const lengthRule = defineRuleKind({
  type: 'length',
  props: rangeSchema(10_000),
  description: 'The body has this many characters. Markdown marks and links count too.',
  example: { max: 400 },
  label: (range) => ({ name: '文字数', value: labelRange(range, '字') }),
  check: (range) => ({
    met: ({ chars }) => isWithinRange(range, chars),
    requirement: describeRange(range, 'characters'),
    got: ({ chars }) => `${chars} characters`,
  }),
});
