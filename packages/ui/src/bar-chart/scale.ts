import { truncateLabel } from '../_chart-svg/truncate';
import { scaleLinear } from 'd3-scale';

export type Bar = { readonly label: string; readonly value: number };

const WIDTH = 340;
const ROW = 28;
const TOP = 8;
const LABEL_WIDTH = 92;
const LABEL_CELLS = 14;
const NEGATIVE_GUTTER = 44;
const VALUE_WIDTH = 48;

type BarModel = {
  readonly layout: { readonly width: number; readonly height: number; readonly labelX: number };
  readonly rowHeight: number;
  readonly barHeight: number;
  readonly zeroX: number;
  readonly bars: readonly {
    readonly label: string;
    readonly fullLabel: string;
    readonly value: number;
    readonly valueLabel: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
  }[];
};

const grouped = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const SUFFIXES = ['M', 'B', 'T'] as const;

/** At most 7 characters: grouped below a million, then 1.2M / 3.4B / 5.6T, then exponent form. */
const compactNumber = (value: number): string => {
  const magnitude = Math.abs(value);
  if (magnitude < 1_000_000) return grouped.format(value);
  const step = Math.min(SUFFIXES.length, Math.floor(Math.log10(magnitude) / 3) - 2);
  const scaled = value / 1000 ** (step + 2);
  return step >= SUFFIXES.length || Math.abs(scaled) >= 1000 ? value.toExponential(1).replace('e+', 'e') : `${Number(scaled.toFixed(1))}${SUFFIXES[step] ?? ''}`;
};

export const barModel = ({ bars }: { readonly bars: readonly Bar[] }): BarModel => {
  const values = bars.map((bar) => bar.value);
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const x = scaleLinear()
    .domain(low === high ? [0, 1] : [low, high])
    .range([LABEL_WIDTH + (low < 0 ? NEGATIVE_GUTTER : 0), WIDTH - VALUE_WIDTH]);
  const zeroX = x(0);
  return {
    layout: { width: WIDTH, height: TOP * 2 + ROW * bars.length, labelX: LABEL_WIDTH - 6 },
    rowHeight: ROW,
    barHeight: ROW - 8,
    zeroX,
    bars: bars.map((bar, position) => ({
      label: truncateLabel(bar.label, LABEL_CELLS),
      fullLabel: bar.label,
      value: bar.value,
      valueLabel: compactNumber(bar.value),
      x: Math.min(zeroX, x(bar.value)),
      y: TOP + ROW * position,
      width: Math.abs(x(bar.value) - zeroX),
    })),
  };
};

export const barTable = ({ bars, unit }: { readonly bars: readonly Bar[]; readonly unit?: string | undefined }) => ({
  columns: ['項目', unit === undefined ? '値' : `値 (${unit})`],
  rows: bars.map((bar) => [bar.label, String(bar.value)]),
});

export const BAR_LEGEND: readonly { readonly name: string; readonly colorIndex: number }[] = [];
