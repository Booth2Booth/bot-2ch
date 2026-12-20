import { spanFactor } from '../_chart-svg/span-factor';
import { truncateLabel } from '../_chart-svg/truncate';
import { scaleLinear } from 'd3-scale';

export type Bar = { readonly label: string; readonly value: number };

const WIDTH = 340;
const ROW = 28;
const TOP = 8;
const LABEL_WIDTH = 92;
const LABEL_CELLS = 14;
const NEGATIVE_GUTTER = 58;
const VALUE_WIDTH = 56;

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

const LABEL_BUDGET = 7;
const SUFFIXES = [
  ['K', 3],
  ['M', 6],
  ['B', 9],
  ['T', 12],
] as const;
// `negative` leaves out the sign of a value that rounds to zero, so -0.001 reads 0.
const GROUPED = [2, 1, 0].map((digits) => new Intl.NumberFormat('en-US', { maximumFractionDigits: digits, signDisplay: 'negative' }));

/** 1.2M for 1_234_567 at power 6, unless the rounded number reaches 1000 (that reads as the next suffix). */
const scaled = (value: number, suffix: string, power: number, digits: number): readonly string[] => {
  const rounded = Number((value / 10 ** power).toFixed(digits));
  return Math.abs(rounded) < 1000 ? [`${rounded}${suffix}`] : [];
};
const exponents = (value: number): readonly string[] => [1, 0].map((digits) => value.toExponential(digits).replace('e+', 'e'));

/** Labels from the most precise down: grouped below a million, then K / M / B / T from the value's own size, then exponent form. */
const labelCandidates = (value: number): readonly string[] => {
  const magnitude = Math.abs(value);
  const grouped = magnitude < 1_000_000 ? GROUPED.map((format) => format.format(value)) : [];
  const suffixed = SUFFIXES.filter(([, power]) => 10 ** (power + 3) > magnitude).flatMap(([suffix, power]) => [...scaled(value, suffix, power, 1), ...scaled(value, suffix, power, 0)]);
  return [...grouped, ...suffixed, ...exponents(value)];
};

/** The most precise label of at most LABEL_BUDGET characters; the last candidate always fits. */
const compactNumber = (value: number): string => {
  const candidates = labelCandidates(value);
  return candidates.find((label) => label.length <= LABEL_BUDGET) ?? candidates.at(-1) ?? '';
};

export const barModel = ({ bars }: { readonly bars: readonly Bar[] }): BarModel => {
  const values = bars.map((bar) => bar.value);
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const factor = spanFactor(low, high);
  const scale = scaleLinear()
    .domain(low === high ? [0, 1] : [low * factor, high * factor])
    .range([LABEL_WIDTH + (low < 0 ? NEGATIVE_GUTTER : 0), WIDTH - VALUE_WIDTH]);
  const x = (value: number): number => scale(value * factor);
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
