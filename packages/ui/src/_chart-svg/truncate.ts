// Widths in tenths of a cell; a cell is half of a CJK glyph. Latin text is proportional, so letters differ.
const NARROW = new Set(Array.from("iljI.,:;'!|` "));
const WIDE = new Set(Array.from('mwMW@%'));

const isWide = (character: string): boolean => (character.codePointAt(0) ?? 0) >= 0x2e80;
const isCapital = (character: string): boolean => character >= 'A' && character <= 'Z';

const tenthsOf = (character: string): number => {
  if (isWide(character)) return 20;
  if (WIDE.has(character)) return 18;
  if (NARROW.has(character)) return 5;
  if (isCapital(character)) return 14;
  return 12;
};

/** How many cells `text` takes up. */
export const cellsOf = (text: string): number => Array.from(text).reduce((sum, character) => sum + tenthsOf(character), 0) / 10;

/** Keeps the start of `text` within `cells` (CJK counts 2, Latin by its letter width) and ends with "…" when it had to cut. */
export const truncateLabel = (text: string, cells: number): string => {
  const characters = Array.from(text);
  if (cellsOf(text) <= cells) return text;
  // Japanese fonts draw "…" full width, so it takes two cells.
  const budget = (cells - 2) * 10;
  const kept = characters.reduce<{ readonly text: string; readonly used: number }>(
    (acc, character) => (acc.used + tenthsOf(character) <= budget ? { text: acc.text + character, used: acc.used + tenthsOf(character) } : { ...acc, used: budget + 1 }),
    { text: '', used: 0 },
  );
  return `${kept.text}…`;
};
