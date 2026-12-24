import { wrapLabel, type TextBlock } from '../_diagram-svg/wrap-label';

type Column = { readonly name: string; readonly type?: string | undefined; readonly key?: 'primary' | 'foreign' | 'both' | undefined };
export type Entity = { readonly id: string; readonly label: string; readonly columns: readonly Column[] };

/** A text of a table; `y` is its top, and both are measured from the corner of the table. */
export type Cell = { readonly block: TextBlock; readonly x: number; readonly y: number; readonly anchor: 'start' | 'end' };
export type EntityTable = {
  readonly width: number;
  readonly height: number;
  readonly header: { readonly block: TextBlock; readonly height: number };
  readonly cells: readonly Cell[];
};

export const PADDING = { x: 8, y: 4 };
const COLUMN_GAP = 12;
const ROW_GAP = 4;

const KEY_TEXT = { primary: 'PK', foreign: 'FK', both: 'PK FK' } as const;

export const keyText = (key: Column['key']): string => (key === undefined ? '' : KEY_TEXT[key]);

type Row = { readonly key: TextBlock; readonly name: TextBlock; readonly type: TextBlock };

const rowOf = ({ key, name, type = '' }: Column): Row => ({ key: wrapLabel(keyText(key)), name: wrapLabel(name), type: wrapLabel(type) });
const rowHeight = ({ key, name, type }: Row): number => Math.max(key.height, name.height, type.height);
const widest = (blocks: readonly TextBlock[]): number => Math.max(...blocks.map(({ width }) => width));
/** The room of a column of the table with its gap; one that is empty in every row takes none. */
const withGap = (width: number): number => (width === 0 ? 0 : width + COLUMN_GAP);

/** Measures a table: its name, then a row of key, name and type for each column. */
export const measureEntity = ({ label, columns }: Entity): EntityTable => {
  const block = wrapLabel(label);
  const header = { block, height: block.height + PADDING.y * 2 };
  const rows = columns.map(rowOf);
  const keyWidth = withGap(widest(rows.map(({ key }) => key)));
  const nameWidth = widest(rows.map(({ name }) => name));
  const typeWidth = widest(rows.map(({ type }) => type));
  const inner = Math.max(block.width, keyWidth + nameWidth + (typeWidth === 0 ? 0 : COLUMN_GAP + typeWidth));
  const width = inner + PADDING.x * 2;

  const cells = rows.flatMap((row, index): readonly Cell[] => {
    const y = header.height + PADDING.y + rows.slice(0, index).reduce((sum, above) => sum + rowHeight(above) + ROW_GAP, 0);
    const drawn: readonly Cell[] = [
      { block: row.key, x: PADDING.x, y, anchor: 'start' },
      { block: row.name, x: PADDING.x + keyWidth, y, anchor: 'start' },
      { block: row.type, x: width - PADDING.x, y, anchor: 'end' },
    ];
    return drawn.filter(({ block }) => block.width > 0);
  });
  const body = rows.reduce((sum, row) => sum + rowHeight(row) + ROW_GAP, -ROW_GAP);
  return { width, height: header.height + PADDING.y * 2 + body, header, cells };
};
