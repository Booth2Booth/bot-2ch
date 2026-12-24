import type { Box, Point } from '../_diagram-svg/graph-layout';
import { wrapLabel, type TextBlock } from '../_diagram-svg/wrap-label';
import type { ChartFrameProps } from '../chart-frame';
import { COUNT_TEXT, type Count } from './count-text';
import { keyText, measureEntity, type Entity, type EntityTable } from './entity-table';
import { layoutRelations } from './relation-layout';

export type ERChartProps = {
  readonly title: string;
  readonly direction?: 'down' | 'right' | undefined;
  readonly entities: readonly Entity[];
  /** `from` and `to` are ids of entities. */
  readonly relations: readonly { readonly from: string; readonly to: string; readonly fromCount: Count; readonly toCount: Count; readonly label?: string | undefined }[];
};

type CountLabel = { readonly text: string; readonly box: Box; readonly x: number; readonly anchor: 'middle' | 'end' };
export type ERModel = {
  readonly width: number;
  readonly height: number;
  readonly tables: readonly (EntityTable & { readonly box: Box })[];
  readonly relations: readonly {
    readonly points: readonly Point[];
    readonly counts: readonly [CountLabel, CountLabel];
    readonly label?: { readonly block: TextBlock; readonly box: Box } | undefined;
  }[];
};

/** Between a relation's label and the line that runs up to it. */
const LABEL_PADDING = 4;

const paddedSize = ({ width, height }: TextBlock) => ({ width: width + LABEL_PADDING * 2, height: height + LABEL_PADDING * 2 });

// Lines that run down have their counts to the left: a short one in the middle of its box would sit as near to the next line.
const countLabel = (count: Count, box: Box, direction: 'down' | 'right'): CountLabel =>
  direction === 'down' ? { text: COUNT_TEXT[count], box, x: box.x + box.width, anchor: 'end' } : { text: COUNT_TEXT[count], box, x: box.x + box.width / 2, anchor: 'middle' };

export const erModel = ({ direction = 'right', entities, relations }: ERChartProps): ERModel => {
  const positions = new Map(entities.map(({ id }, index) => [id, index]));
  const drawable = relations.flatMap(({ from, to, label, fromCount, toCount }) => {
    const ends = { from: positions.get(from), to: positions.get(to) };
    if (ends.from === undefined || ends.to === undefined) return [];
    return [{ from: ends.from, to: ends.to, fromCount, toCount, block: label === undefined ? undefined : wrapLabel(label) }];
  });
  const tables = entities.map(measureEntity);
  const layout = layoutRelations({
    direction,
    tables: tables.map(({ width, height }) => ({ width, height })),
    relations: drawable.map(({ from, to, block }) => ({ from, to, label: block === undefined ? undefined : paddedSize(block) })),
  });

  return {
    width: layout.width,
    height: layout.height,
    tables: layout.tables.flatMap((box, index) => {
      const table = tables[index];
      return table === undefined ? [] : [{ ...table, box }];
    }),
    relations: layout.relations.flatMap(({ points, counts, label: box }, index) => {
      const relation = drawable[index];
      if (relation === undefined) return [];

      const { fromCount, toCount, block } = relation;
      const label = block === undefined || box === undefined ? undefined : { block, box };
      return [{ points, counts: [countLabel(fromCount, counts[0], direction), countLabel(toCount, counts[1], direction)] as const, label }];
    }),
  };
};

/** The same in words: a row for every column, then one for every relation. */
export const erTable = ({ entities, relations }: ERChartProps): ChartFrameProps['table'] => {
  const labels = new Map(entities.map(({ id, label }) => [id, label]));
  const columnRows = entities.flatMap(({ label, columns }) => columns.map(({ name, type = '', key }) => [label, name, type, keyText(key), '']));
  const relationRows = relations.map(({ from, to, fromCount, toCount, label }) => {
    const text = `${COUNT_TEXT[fromCount]}—${COUNT_TEXT[toCount]} ${labels.get(to) ?? to}`;
    return [labels.get(from) ?? from, '', '', '', label === undefined ? text : `${text}（${label}）`];
  });
  return { columns: ['テーブル', '列', '型', 'キー', '関係'], rows: [...columnRows, ...relationRows] };
};
