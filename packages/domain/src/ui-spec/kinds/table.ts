import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';
import { MAX_ROW_VALUES, finiteNumberSchema, UI_LIMITS } from '../ui-spec';

const column = z.object({ label: z.string().min(1).max(40), align: z.enum(['start', 'end']).optional() });
const cell = z.union([finiteNumberSchema, z.string().max(200)]);

const props = z
  .object({
    title: z.string().min(1).max(80),
    columns: z.array(column).min(1).max(UI_LIMITS.columnsPerTable),
    rows: z.array(z.array(cell).max(MAX_ROW_VALUES)).min(1).max(UI_LIMITS.rowsPerTable),
  })
  .superRefine(({ columns, rows }, context) => {
    for (const [index, { length }] of rows.entries()) {
      if (length === columns.length) continue;
      context.addIssue({ code: 'custom', path: ['rows', index], message: `has ${length} cells, but the table has ${columns.length} columns` });
    }
  });

export const tableKind = defineUIKind({
  type: 'Table',
  props,
  description:
    'Table of text and numbers. Every row has one cell per column. A column of numbers is aligned to the end unless align says otherwise. Cells are plain text on one line; a wide table scrolls sideways.',
  markdownOf: () => '',
  acceptsChildren: false,
  drawnValues: ({ columns, rows }) => columns.length * rows.length,
  summarize: ({ title, columns, rows }) => `Table「${title}」${columns.length} 列 / ${rows.length} 行: ${columns.map(({ label }) => label).join(', ')}`,
  example: {
    root: 'table',
    elements: {
      table: exampleElement(props, 'Table', {
        title: '当番',
        columns: [{ label: '曜日' }, { label: '担当' }, { label: '件数' }],
        rows: [
          ['月', '父', 12],
          ['火', '母', 8],
        ],
      }),
    },
  },
});
