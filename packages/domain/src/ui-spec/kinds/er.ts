import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';
import { UI_LIMITS, VALUES_PER_DIAGRAM_ITEM } from '../ui-spec';

const id = z.string().min(1).max(40);
// A blank text draws an empty box or row, or a gap in a line.
const name = id.regex(/\S/, 'a name needs a character other than whitespace');
const count = z.enum(['one', 'zeroOrOne', 'oneOrMore', 'zeroOrMore']);
const column = z.object({ name, type: name.optional(), key: z.enum(['primary', 'foreign', 'both']).optional() });
const entity = z.object({ id, label: name, columns: z.array(column).min(1).max(UI_LIMITS.columnsPerEntity) });
const relation = z.object({ from: id, to: id, fromCount: count, toCount: count, label: name.optional() });

type Entity = z.output<typeof entity>;
type Relation = z.output<typeof relation>;
type Issue = { readonly path: readonly (string | number)[]; readonly message: string };

/** The values that repeat an earlier one, with their positions. */
const repeatsIn = (values: readonly string[]): readonly { readonly value: string; readonly index: number }[] =>
  values.flatMap((value, index) => (values.indexOf(value) < index ? [{ value, index }] : []));

const idIssues = (entities: readonly Entity[]): readonly Issue[] =>
  repeatsIn(entities.map(({ id }) => id)).map(({ value, index }) => ({ path: ['entities', index, 'id'], message: `id "${value}" is used twice` }));

const columnIssues = (entities: readonly Entity[]): readonly Issue[] =>
  entities.flatMap(({ columns }, index) =>
    repeatsIn(columns.map((one) => one.name)).map(({ value, index: at }) => ({ path: ['entities', index, 'columns', at, 'name'], message: `column "${value}" is used twice` })),
  );

const endIssues = (entities: readonly Entity[], relations: readonly Relation[]): readonly Issue[] => {
  const known = new Set(entities.map(({ id }) => id));
  return relations.flatMap((one, index) =>
    (['from', 'to'] as const).filter((end) => !known.has(one[end])).map((end) => ({ path: ['relations', index, end], message: `unknown entity "${one[end]}"` })),
  );
};

const props = z
  .object({
    title: z.string().min(1).max(80),
    direction: z.enum(['down', 'right']).optional(),
    entities: z.array(entity).min(1).max(UI_LIMITS.entitiesPerER),
    relations: z.array(relation).max(UI_LIMITS.relationsPerER),
  })
  .superRefine(({ entities, relations }, context) => {
    for (const { path, message } of [...idIssues(entities), ...columnIssues(entities), ...endIssues(entities, relations)]) {
      context.addIssue({ code: 'custom', path: [...path], message });
    }
  });

const COUNT_TEXT: Readonly<Record<z.output<typeof count>, string>> = { one: '1', zeroOrOne: '0..1', oneOrMore: '1..*', zeroOrMore: '0..*' };
const LISTED_RELATIONS = 6;

const relationsText = ({ entities, relations }: z.output<typeof props>): string => {
  const labels = new Map(entities.map(({ id, label }) => [id, label]));
  const listed = relations.slice(0, LISTED_RELATIONS).map(({ from, to, fromCount, toCount }) => `${labels.get(from)} ${COUNT_TEXT[fromCount]}—${COUNT_TEXT[toCount]} ${labels.get(to)}`);
  const rest = relations.length - listed.length;
  return [...listed, ...(rest > 0 ? [`ほか ${rest} 関係`] : [])].join('; ');
};

export const erKind = defineUIKind({
  type: 'ER',
  props,
  description:
    'Tables with their columns, and the relations between them: use for a database schema. Each relation joins two entity ids; fromCount and toCount say how many rows of that side take part (one thread has zeroOrMore posts: fromCount one, toCount zeroOrMore). Several relations between the same tables, and one from a table to itself, are fine. direction defaults to right.',
  markdownOf: () => '',
  acceptsChildren: false,
  drawnValues: ({ entities, relations }) => (entities.length + relations.length) * VALUES_PER_DIAGRAM_ITEM + entities.reduce((sum, { columns }) => sum + columns.length, 0),
  summarize: (er) => {
    const relations = relationsText(er);
    return `ER「${er.title}」${er.entities.length} テーブル, ${er.relations.length} 関係${relations === '' ? '' : `: ${relations}`}`;
  },
  example: {
    root: 'er',
    elements: {
      er: exampleElement(props, 'ER', {
        title: '板',
        entities: [
          {
            id: 'threads',
            label: 'threads',
            columns: [
              { name: 'id', type: 'text', key: 'primary' },
              { name: 'title', type: 'text' },
            ],
          },
          {
            id: 'posts',
            label: 'posts',
            columns: [
              { name: 'id', type: 'text', key: 'primary' },
              { name: 'thread_id', type: 'text', key: 'foreign' },
            ],
          },
        ],
        relations: [{ from: 'threads', to: 'posts', fromCount: 'one', toCount: 'zeroOrMore', label: '持つ' }],
      }),
    },
  },
});
