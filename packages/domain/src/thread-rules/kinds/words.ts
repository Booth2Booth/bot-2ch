import { z } from 'zod';
import { toOneLine } from '../../one-line';
import { defineRuleKind } from '../define-rule-kind';
import { fold } from '../fold';

const wordsSchema = z.array(z.string().overwrite(toOneLine).trim().min(1).max(40)).min(1).max(10).optional();

const quoted = (words: readonly string[], joint: string): string => words.map((word) => JSON.stringify(word)).join(joint);

const part = (prefix: string, words: readonly string[] | undefined, joint: string): readonly string[] => (words === undefined ? [] : [`${prefix}${quoted(words, joint)}`]);

const partLabel = (words: readonly string[] | undefined, suffix: string): readonly string[] => (words === undefined ? [] : [`${words.map((word) => `「${word}」`).join('')}${suffix}`]);

export const wordsRule = defineRuleKind({
  type: 'words',
  props: z
    .strictObject({ any: wordsSchema, all: wordsSchema, none: wordsSchema })
    .refine(({ any, all, none }) => any !== undefined || all !== undefined || none !== undefined, 'give `any`, `all` or `none`'),
  description: 'The body has at least one of `any`, each of `all`, and none of `none`. Case and full or half width do not matter.',
  example: { any: ['#jungle', '#dnb'], none: ['spoiler'] },
  label: ({ any, all, none }) => ({
    name: '語句',
    value: [...partLabel(any, 'のどれかを含む'), ...partLabel(all, 'をすべて含む'), ...partLabel(none, 'を含まない')].join('、'),
  }),
  check: ({ any, all = [], none = [] }) => ({
    met: ({ text }) => {
      const body = fold(text);
      const has = (word: string): boolean => body.includes(fold(word));
      return (any === undefined || any.some(has)) && all.every(has) && !none.some(has);
    },
    requirement: `a body ${[...part('with ', any, ' or '), ...part('with ', all.length === 0 ? undefined : all, ' and '), ...part('without ', none.length === 0 ? undefined : none, ' or ')].join(', ')}`,
  }),
});
