// The font ships as slices, each covering some code points (repositories/og-font-coverage.json, CSS unicode-range notation).

type CodeRange = readonly [start: number, end: number];

export type FontSlice = { readonly id: string; readonly ranges: readonly CodeRange[] };

/** `3041-3096`, or `25ee8` for a single code point (its end is then the whole text again). */
const toRange = (range: string): CodeRange => [Number.parseInt(range, 16), Number.parseInt(range.slice(range.indexOf('-') + 1), 16)];

/** `U+25ee8,U+3041-3096`, both ends inclusive. */
export const parseRanges = (text: string): readonly CodeRange[] => [...text.matchAll(/[0-9a-f]+(?:-[0-9a-f]+)?/gi)].map(([range]) => toRange(range));

export const parseSlices = (coverage: Readonly<Record<string, string>>): readonly FontSlice[] => Object.entries(coverage).map(([id, text]) => ({ id, ranges: parseRanges(text) }));

/** The slice that draws a character: the first one that covers it. */
export const sliceOf = (slices: readonly FontSlice[], char: string): FontSlice | undefined => {
  const code = char.codePointAt(0) ?? Number.NaN;
  return slices.find(({ ranges }) => ranges.some(([start, end]) => start <= code && code <= end));
};

export const covers = (slices: readonly FontSlice[], char: string): boolean => sliceOf(slices, char) !== undefined;

/** The slices that draw a text, in the table's order. */
export const pickSlices = (slices: readonly FontSlice[], text: string): readonly FontSlice[] => {
  const needed = new Set([...new Set(text)].map((char) => sliceOf(slices, char)));
  return slices.filter((slice) => needed.has(slice));
};
