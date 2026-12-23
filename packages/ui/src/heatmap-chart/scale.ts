import { compactNumber } from '../_chart-svg/compact-number';
import { spanFactor } from '../_chart-svg/span-factor';
import { cellsOf, truncateLabel } from '../_chart-svg/truncate';

export type HeatmapRow = { readonly label: string; readonly values: readonly (number | null)[] };
export type HeatLevel = 1 | 2 | 3 | 4 | 5;

const WIDTH = 340;
const LABEL_WIDTH = 72;
const LABEL_CELLS = 10;
const TOP = 22;
const SCALE_HEIGHT = 30;
const CELL_WIDTH = 6.6;
const MIN_ROW = 20;
const MAX_ROW = 28;
const MIN_COLUMN_CELLS = 6;
const SCALE_CELLS = 12;
export const LEVELS: readonly HeatLevel[] = [1, 2, 3, 4, 5];
const NO_DATA = '—';

type HeatmapInput = { readonly columns: readonly string[]; readonly rows: readonly HeatmapRow[]; readonly unit?: string | undefined };

type HeatmapModel = {
  readonly layout: { readonly width: number; readonly height: number; readonly labelX: number; readonly headerY: number };
  readonly cellWidth: number;
  readonly rowHeight: number;
  readonly columnLabels: readonly { readonly x: number; readonly label: string; readonly anchor: 'middle' | 'end' }[];
  readonly rowLabels: readonly { readonly y: number; readonly label: string; readonly fullLabel: string }[];
  readonly cells: readonly {
    readonly x: number;
    readonly y: number;
    readonly name: string;
    /** Left out for a cell without data. */
    readonly level: HeatLevel | undefined;
    /** Left out of every cell when one value would not fit. */
    readonly valueLabel: string | undefined;
  }[];
  readonly scale: { readonly y: number; readonly low: string; readonly high: string };
};

const levelScale = (low: number, high: number): ((value: number) => HeatLevel) => {
  if (low === high) return () => 3;
  const factor = spanFactor(low, high);
  const span = high * factor - low * factor;
  return (value) => LEVELS[Math.min(LEVELS.length - 1, Math.floor(((value * factor - low * factor) / span) * LEVELS.length))] ?? 1;
};

const textWidth = (text: string): number => cellsOf(text) * CELL_WIDTH + 4;

/** Every column when its label fits, else every second, third… so that the labels do not touch. */
const columnLabelsOf = (columns: readonly string[], cellWidth: number): HeatmapModel['columnLabels'] => {
  const budget = Math.max(MIN_COLUMN_CELLS, Math.floor((cellWidth - 4) / CELL_WIDTH));
  const labels = columns.map((column) => truncateLabel(column, budget));
  const widest = Math.max(...labels.map(textWidth));
  const step = Math.max(1, Math.ceil(widest / cellWidth));
  return labels
    .map((label, index) => ({ label, center: LABEL_WIDTH + cellWidth * (index + 0.5) }))
    .filter((_, index) => index % step === 0)
    .map(({ label, center }) => (center + textWidth(label) / 2 > WIDTH ? { x: WIDTH, label, anchor: 'end' } : { x: center, label, anchor: 'middle' }));
};

export const heatmapModel = ({ columns, rows, unit = '' }: HeatmapInput): HeatmapModel => {
  const numbers = rows.flatMap(({ values }) => values.filter((value) => value !== null));
  const [low, high] = [Math.min(...numbers), Math.max(...numbers)];
  const levelOf = levelScale(low, high);
  const cellWidth = (WIDTH - LABEL_WIDTH) / columns.length;
  const rowHeight = Math.min(MAX_ROW, Math.max(MIN_ROW, cellWidth));
  const labelOf = (value: number | null): string => (value === null ? NO_DATA : compactNumber(value));
  const fits = numbers.every((value) => textWidth(compactNumber(value)) <= cellWidth);
  const bodyHeight = rowHeight * rows.length;
  return {
    layout: { width: WIDTH, height: TOP + bodyHeight + SCALE_HEIGHT, labelX: LABEL_WIDTH - 6, headerY: TOP - 8 },
    cellWidth,
    rowHeight,
    columnLabels: columnLabelsOf(columns, cellWidth),
    rowLabels: rows.map(({ label }, index) => ({ y: TOP + rowHeight * (index + 0.5), label: truncateLabel(label, LABEL_CELLS), fullLabel: label })),
    cells: rows.flatMap(({ label, values }, rowIndex) =>
      values.map((value, columnIndex) => ({
        x: LABEL_WIDTH + cellWidth * columnIndex,
        y: TOP + rowHeight * rowIndex,
        name: `${label} / ${columns[columnIndex] ?? ''}: ${value === null ? NO_DATA : `${value}${unit}`}`,
        level: value === null ? undefined : levelOf(value),
        valueLabel: fits ? labelOf(value) : undefined,
      })),
    ),
    scale: { y: TOP + bodyHeight + 10, low: truncateLabel(`${compactNumber(low)}${unit}`, SCALE_CELLS), high: truncateLabel(`${compactNumber(high)}${unit}`, SCALE_CELLS) },
  };
};

export const heatmapTable = ({ columns, rows, unit }: HeatmapInput) => ({
  columns: [unit === undefined ? '項目' : `項目 (${unit})`, ...columns],
  rows: rows.map(({ label, values }) => [label, ...values.map((value) => (value === null ? NO_DATA : String(value)))]),
});
