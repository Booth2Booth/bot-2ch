import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';
import { MAX_ROW_VALUES, finiteNumberSchema, UI_LIMITS } from '../ui-spec';

const label = z.string().min(1).max(40);
const row = z.object({ label, values: z.array(finiteNumberSchema.nullable()).max(MAX_ROW_VALUES) });

const numbersOf = (rows: readonly z.output<typeof row>[]): readonly number[] => rows.flatMap(({ values }) => values.filter((value) => value !== null));

const props = z
  .object({
    title: z.string().min(1).max(80),
    unit: z.string().min(1).max(16).optional(),
    columns: z.array(label).min(1).max(UI_LIMITS.columnsPerHeatmap),
    rows: z.array(row).min(1).max(UI_LIMITS.rowsPerHeatmap),
  })
  .superRefine(({ columns, rows }, context) => {
    for (const [index, { values }] of rows.entries()) {
      if (values.length === columns.length) continue;
      context.addIssue({ code: 'custom', path: ['rows', index, 'values'], message: `has ${values.length} values, but there are ${columns.length} columns` });
    }
    if (numbersOf(rows).length === 0) context.addIssue({ code: 'custom', path: ['rows'], message: 'needs at least one number' });
  });

export const heatmapKind = defineUIKind({
  type: 'Heatmap',
  props,
  description:
    'Grid of cells shaded by value, for example posts per weekday and hour. Every row has one value per column; use null for no data. Values are written in the cells when there are few enough columns.',
  markdownOf: () => '',
  acceptsChildren: false,
  drawnValues: ({ columns, rows }) => columns.length * rows.length,
  summarize: ({ title, columns, rows }) => {
    const values = numbersOf(rows);
    return `Heatmap「${title}」${rows.length} 行 / ${columns.length} 列, ${Math.min(...values)}〜${Math.max(...values)}`;
  },
  example: {
    root: 'chart',
    elements: {
      chart: exampleElement(props, 'Heatmap', {
        title: '時間帯',
        unit: '件',
        columns: ['朝', '昼', '夜'],
        rows: [
          { label: '平日', values: [4, 12, 42] },
          { label: '休日', values: [0, null, 30] },
        ],
      }),
    },
  },
});
