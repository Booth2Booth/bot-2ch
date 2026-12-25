import { z } from 'zod';
import { toOneLine } from '../../one-line';
import { defineRuleKind } from '../define-rule-kind';
import { fold } from '../fold';

const MAX_NAME_CHARS = 40;
/** The marks of a list, a quote or a bold name, and the name itself, end well before this. */
const NAME_SCAN = 80;

const VALUE = {
  text: { starts: /./, requirement: '', label: '' },
  number: { starts: /^[+\-\u2212]?\d/, requirement: ' (it starts with a number)', label: '（数）' },
  date: { starts: /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?!\d)/, requirement: ' (it starts with a date, YYYY-MM-DD)', label: '（YYYY-MM-DD）' },
  url: { starts: /^(?:\[[^\]]*\]\()?https?:\/\/[^\s/]/, requirement: ' (it starts with an http(s) URL)', label: '（URL）' },
} as const;

/** The name of a line without its emphasis, quote, heading, list and task marks. */
const toName = (text: string): string =>
  text
    .replace(/[*_`~]/g, '')
    .replace(/^[\s>#]+/, '')
    .replace(/^(?:[-+]|\d+[.)])\s/, '')
    .trim()
    .replace(/^\[[ x]\]\s/, '')
    .trim();

const nameSchema = z
  .string()
  .overwrite(toOneLine)
  .trim()
  .max(MAX_NAME_CHARS)
  .refine((name) => !fold(name).includes(':'), 'a name without a colon')
  .refine((name) => toName(name) !== '', 'a name with more than Markdown marks');

type Field = { readonly name: string; readonly value?: keyof typeof VALUE | undefined };
type Line = { readonly name: string; readonly value: string };

const keyOf = ({ name }: Field): string => toName(fold(name));

const hasName = (line: string): boolean => line.slice(0, NAME_SCAN).includes(':');

const toLine = (line: string): Line => {
  const colon = line.indexOf(':');
  return { name: toName(line.slice(0, colon)), value: line.slice(colon + 1).replace(/^[\s*_`~<]+/, '') };
};

const missingFields = (fields: readonly Field[], text: string): readonly Field[] => {
  const lines = fold(text)
    .split(/[\r\n]/)
    .filter(hasName)
    .map(toLine);
  return fields.filter((field) => !lines.some((line) => line.name === keyOf(field) && VALUE[field.value ?? 'text'].starts.test(line.value)));
};

const listed = (fields: readonly Field[]): string => fields.map(({ name, value = 'text' }) => `${JSON.stringify(name)}${VALUE[value].requirement}`).join(', ');

export const fieldsRule = defineRuleKind({
  type: 'fields',
  props: z.strictObject({
    fields: z
      .array(z.strictObject({ name: nameSchema, value: z.enum(['text', 'number', 'date', 'url']).optional() }))
      .min(1)
      .max(10)
      .refine((fields) => new Set(fields.map(keyOf)).size === fields.length, 'each name once'),
  }),
  description:
    'The body has a line `<name>: <value>` for each of `fields`, such as `BPM: 128`. `value` says how that value starts: any text (default), a number, a date (YYYY-MM-DD) or an http(s) URL, also as a Markdown link.',
  example: { fields: [{ name: 'Title' }, { name: 'BPM', value: 'number' }] },
  label: ({ fields }) => ({ name: '項目', value: fields.map(({ name, value = 'text' }) => `${name}${VALUE[value].label}`).join('、') }),
  check: ({ fields }) => ({
    met: ({ text }) => missingFields(fields, text).length === 0,
    requirement: `a line \`<name>: <value>\` for each of ${listed(fields)}`,
    got: ({ text }) => `no such line for ${listed(missingFields(fields, text))}`,
  }),
});
