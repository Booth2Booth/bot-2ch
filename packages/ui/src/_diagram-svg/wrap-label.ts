import { cellsOf, clustersOf } from '../_chart-svg/truncate';

export const LINE_HEIGHT = 16;
const MAX_LINE_WIDTH = 168;
const FONT_SIZE = 12;
// A cell is half of a CJK glyph.
const CELL = FONT_SIZE / 2;

// Drawn by LINE Seed JP wider than their cells say.
const OUTSIZED: ReadonlyMap<string, number> = new Map([
  ['W', 14],
  ['@', 14],
  ['%', 13],
  ['#', 10.5],
]);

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

/** What a line must not break: a word, or a single CJK glyph or emoji. `gap` is the space it had before it. */
type Token = { readonly gap: string; readonly text: string };

const isBreakable = (cluster: string): boolean => (cluster.codePointAt(0) ?? 0) >= 0x2e80;

const tokensOfWord = (word: string): readonly string[] =>
  clustersOf(word).reduce<readonly string[]>((tokens, cluster) => {
    const last = tokens.at(-1);
    if (last === undefined || isBreakable(cluster) || isBreakable(last)) return [...tokens, cluster];
    return [...tokens.slice(0, -1), last + cluster];
  }, []);

const tokensOf = (label: string): readonly Token[] =>
  label
    .trim()
    .split(/\s+/)
    .flatMap((word, at) => tokensOfWord(word).map((text, index) => ({ gap: at > 0 && index === 0 ? ' ' : '', text })));

/** Cuts a word longer than a line; a cluster wider than the line takes one to itself. */
const splitWord = (word: string, maxWidth: number): readonly string[] =>
  clustersOf(word).reduce<readonly string[]>((pieces, cluster) => {
    const last = pieces.at(-1);
    if (last === undefined || estimateWidth(last + cluster) > maxWidth) return [...pieces, cluster];
    return [...pieces.slice(0, -1), last + cluster];
  }, []);

const addToken = (lines: readonly string[], { gap, text }: Token, maxWidth: number): readonly string[] => {
  const last = lines.at(-1);
  if (last !== undefined && estimateWidth(last + gap + text) <= maxWidth) return [...lines.slice(0, -1), last + gap + text];
  return [...lines, ...splitWord(text, maxWidth)];
};

export type TextBlock = { readonly lines: readonly string[]; readonly width: number; readonly height: number };

/** Breaks a label into lines of at most `maxWidth`, keeping all of it. Runs of whitespace become one space. */
export const wrapLabel = (label: string, maxWidth: number = MAX_LINE_WIDTH): TextBlock => {
  const wrapped = tokensOf(label).reduce<readonly string[]>((lines, token) => addToken(lines, token, maxWidth), []);
  const lines = wrapped.length === 0 ? [''] : wrapped;
  return { lines, width: Math.max(...lines.map(estimateWidth)), height: lines.length * LINE_HEIGHT };
};
