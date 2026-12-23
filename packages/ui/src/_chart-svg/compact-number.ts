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
export const compactNumber = (value: number): string => {
  const candidates = labelCandidates(value);
  return candidates.find((label) => label.length <= LABEL_BUDGET) ?? candidates.at(-1) ?? '';
};

/** Tick labels as the scale writes them, or compact ones when some would not fit and the compact ones still differ. */
export const tickLabels = (values: readonly number[], format: (value: number) => string): readonly string[] => {
  const full = values.map(format);
  if (full.every((label) => label.length <= LABEL_BUDGET)) return full;
  const compact = values.map(compactNumber);
  return new Set(compact).size === compact.length ? compact : full;
};
