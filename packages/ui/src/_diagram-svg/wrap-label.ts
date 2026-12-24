import { cellsOf, clustersOf } from '../_chart-svg/truncate';

export const LINE_HEIGHT = 16;
const MAX_LINE_WIDTH = 168;
const FONT_SIZE = 12;
// A cell is half of a CJK glyph.
const CELL = FONT_SIZE / 2;

// Drawn wider than their cells say, by LINE Seed JP or a system font. Measured in Chromium, rounded up.
const OUTSIZED: ReadonlyMap<string, number> = new Map(
  (
    [
      ['`', 6],
      ['¥€', 9.5],
      ['#', 10.5],
      ['§¨°±´¶×÷‖†‡′″', 12],
      ['¼½¾★☆₩', 12.5],
      ['æœ™%—', 13],
      ['Æ⏎', 13.5],
      ['W@⁇∭∰', 14],
      ['⌫⌦⮐⮑ⅦⅫ⬤', 15],
      ['Ⅷ', 18.5],
    ] as const
  ).flatMap(([characters, width]) => Array.from(characters, (character) => [character, width] as const)),
);

/** Cells alone fall short on Latin text (a digit is 8.7px, not 7.2), so it takes a quarter more; full width stays at 12px. */
const clusterWidth = (cluster: string): number => {
  const outsized = OUTSIZED.get(cluster);
  if (outsized !== undefined) return outsized;

  const cells = cellsOf(cluster);
  if (cells >= 1.6) return Math.max(FONT_SIZE, cells * CELL);
  return cells <= 0.5 ? 4.5 : cells * 7.5;
};

/** How wide `text` is drawn at 12px, on the generous side: the server cannot measure it. */
export const estimateWidth = (text: string): number => clustersOf(text).reduce((sum, cluster) => sum + clusterWidth(cluster), 0);

type Cell = { readonly text: string; readonly width: number };
type Line = readonly Cell[];

const cellOf = (text: string): Cell => ({ text, width: clusterWidth(text) });
const widthOf = (line: Line): number => line.reduce((sum, { width }) => sum + width, 0);
const isSpace = (cell: Cell | undefined): boolean => cell?.text === ' ';

const NOT_FIRST = new Set(Array.from('、。，．,.・：；:;？！?!‼⁇⁈⁉）)」』】〕］]｝}〉》〟’”｡､｣〗〙｠ーぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶヽヾゝゞ々…‥％%'));
const NOT_LAST = new Set(Array.from('（(「『【〔［[｛{〈《〝‘“｢〖〘｟'));

/** The mark itself: an emoji such as ‼️ is the mark and a variation selector. */
const markOf = ({ text }: Cell): string => text.replace('\uFE0F', '');

const isBreakable = ({ text }: Cell): boolean => (text.codePointAt(0) ?? 0) >= 0x2e80;

/** Where a line may end: between words or beside a CJK glyph, or anywhere (`word`) in a word too long for a line. */
type Reach = 'boundary' | 'word';

const canBreakAt = (line: Line, at: number, reach: Reach): boolean => {
  const next = isSpace(line[at]) ? line[at + 1] : line[at];
  const last = line[at - 1];
  if (last === undefined || next === undefined || isSpace(last)) return false;
  if (NOT_LAST.has(markOf(last)) || NOT_FIRST.has(markOf(next))) return false;
  return reach === 'word' || isSpace(line[at]) || isBreakable(last) || isBreakable(next);
};

const lastBreak = (line: Line, reach: Reach): number | undefined => {
  const at = line.findLastIndex((_, index) => canBreakAt(line, index, reach));
  return at === -1 ? undefined : at;
};

const withoutSpace = (line: Line): Line => (isSpace(line[0]) ? line.slice(1) : line);

/** Splits a line that its last cell made too wide, so that the first part fits. */
const breakLine = (line: Line): readonly [Line, Line] => {
  const full = isSpace(line.at(-2)) ? line.length - 2 : line.length - 1;
  const at = lastBreak(line, 'boundary') ?? lastBreak(line, 'word') ?? full;
  return [line.slice(0, at), withoutSpace(line.slice(at))];
};

/** Breaks `line` until what is left fits. A space at its end waits for the character after it. */
const fit = (line: Line, maxWidth: number): readonly Line[] => {
  if (line.length < 2 || isSpace(line.at(-1)) || widthOf(line) <= maxWidth) return [line];
  const [first, rest] = breakLine(line);
  return [first, ...fit(rest, maxWidth)];
};

const addCell = (lines: readonly Line[], cell: Cell, maxWidth: number): readonly Line[] => [...lines.slice(0, -1), ...fit([...(lines.at(-1) ?? []), cell], maxWidth)];

export type TextBlock = { readonly lines: readonly string[]; readonly width: number; readonly height: number };

/** Breaks a label into lines of at most `maxWidth`, keeping all of it. Runs of whitespace become one space. */
export const wrapLabel = (label: string, maxWidth: number = MAX_LINE_WIDTH): TextBlock => {
  const cells = clustersOf(label.trim().replace(/\s+/g, ' ')).map(cellOf);
  const lines = cells.reduce<readonly Line[]>((wrapped, cell) => addCell(wrapped, cell, maxWidth), [[]]);
  return { lines: lines.map((line) => line.map(({ text }) => text).join('')), width: Math.max(...lines.map(widthOf)), height: lines.length * LINE_HEIGHT };
};
