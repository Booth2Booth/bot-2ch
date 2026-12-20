import { decodeInfoString } from './info-string';

export type UIFenceBlock = { readonly start: number; readonly end: number; readonly source: string };

/** `start` / `end` / `next` are UTF-16 indexes; `points` is the code-point index of `start`. */
type Line = { readonly text: string; readonly start: number; readonly end: number; readonly next: number; readonly points: number };
type OpenFence = { readonly marker: string; readonly isUI: boolean; readonly line: Line };
type Scan = { readonly open: OpenFence | undefined; readonly listOffset: number; readonly afterText: boolean };
type Step = { readonly scan: Scan; readonly block: UIFenceBlock | undefined };

const LINE = /([^\r\n]*)(\r\n|\n|\r)?/g;
const OPENING = /^ {0,3}(`{3,}|~{3,})(.*)/;
const CLOSING = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
// A list whose content starts at column 4 or later cannot hold a fence indented 0-3, so only these markers matter.
const LIST_ITEM = /^( {0,3})([-*+]|\d[.)])(?:([ \t]+)(?=\S)|[ \t]*$)/;
const THEMATIC_BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const TRAILING_BREAK = /(\r\n|\n|\r)$/;

const codePointLength = (text: string): number => Array.from(text).length;

const toLine = (found: RegExpExecArray, points: number): Line => {
  const text = found[1] ?? '';
  return { text, start: found.index, end: found.index + text.length, next: found.index + found[0].length, points };
};

/** Lines with their code-point offsets, counted once per line so the whole scan stays linear. */
const linesOf = function* (markdown: string): Generator<Line> {
  let points = 0;
  for (const found of markdown.matchAll(LINE)) {
    const line = toLine(found, points);
    points = points + codePointLength(found[0]);
    yield line;
  }
};

const openingOf = (text: string): Omit<OpenFence, 'line'> | undefined => {
  const found = OPENING.exec(text);
  if (found === null) return undefined;
  const marker = found[1] ?? '';
  const info = (found[2] ?? '').trim();
  if (marker[0] === '`' && info.includes('`')) return undefined;
  return { marker, isUI: decodeInfoString(info) === 'ui' };
};

const closesFence = (text: string, open: OpenFence): boolean => {
  const run = CLOSING.exec(text)?.[1];
  return run !== undefined && run[0] === open.marker[0] && run.length >= open.marker.length;
};

/** Column where the content of a list item starting on this line begins. */
const listContentOffset = (text: string): number | undefined => {
  const found = LIST_ITEM.exec(text);
  if (found === null || THEMATIC_BREAK.test(text)) return undefined;
  const [, indent = '', marker = '', gap = ''] = found;
  const gapWidth = gap.length === 0 || gap.length > 4 ? 1 : gap.length;
  return indent.length + marker.length + gapWidth;
};

const indentOf = (text: string): number => text.length - text.trimStart().length;
const isBlank = (text: string): boolean => text.trim() === '';

const toBlock = (markdown: string, open: OpenFence, closing: Line): UIFenceBlock => ({
  start: open.line.points,
  end: closing.points + codePointLength(closing.text),
  source: markdown.slice(open.line.next, closing.start).replace(TRAILING_BREAK, ''),
});

const stepInFence = (markdown: string, scan: Scan, open: OpenFence, line: Line): Step => {
  if (!closesFence(line.text, open)) return { scan, block: undefined };
  return { scan: { ...scan, open: undefined, listOffset: 0 }, block: open.isUI ? toBlock(markdown, open, line) : undefined };
};

const continuesList = (scan: Scan, text: string): boolean => {
  if (scan.listOffset === 0) return false;
  if (indentOf(text) >= scan.listOffset) return true;
  return scan.afterText && listContentOffset(text) === undefined && openingOf(text) === undefined && !THEMATIC_BREAK.test(text);
};

const stepOutsideFence = (scan: Scan, line: Line): Scan => {
  if (isBlank(line.text)) return { ...scan, afterText: false };
  if (continuesList(scan, line.text)) return { ...scan, afterText: true };
  const item = listContentOffset(line.text);
  if (item !== undefined) return { open: undefined, listOffset: item, afterText: true };
  const opening = openingOf(line.text);
  return { ...scan, open: opening === undefined ? undefined : { ...opening, line }, listOffset: 0 };
};

const step = (markdown: string, scan: Scan, line: Line): Step => (scan.open === undefined ? { scan: stepOutsideFence(scan, line), block: undefined } : stepInFence(markdown, scan, scan.open, line));

const unclosedBlock = (markdown: string, open: OpenFence | undefined, points: number): UIFenceBlock | undefined =>
  open?.isUI === true ? { start: open.line.points, end: points, source: markdown.slice(open.line.next) } : undefined;

// LINE always ends with an empty match at the end of the text, so the last line's offset is the length in code points.
const scanFences = function* (markdown: string): Generator<UIFenceBlock> {
  let scan: Scan = { open: undefined, listOffset: 0, afterText: false };
  let points = 0;
  for (const line of linesOf(markdown)) {
    const next = step(markdown, scan, line);
    scan = next.scan;
    points = line.points;
    if (next.block !== undefined) yield next.block;
  }
  const unclosed = unclosedBlock(markdown, scan.open, points);
  if (unclosed !== undefined) yield unclosed;
};

const upTo = function* <T>(items: Iterable<T>, limit: number): Generator<T> {
  let count = 0;
  for (const item of items) {
    if (count >= limit) return;
    count = count + 1;
    yield item;
  }
};

/** The top-level ```ui fences in order; with `limit`, the scan stops once that many are found. */
export const findUIFences = (markdown: string, { limit = Number.POSITIVE_INFINITY }: { readonly limit?: number } = {}): readonly UIFenceBlock[] => Array.from(upTo(scanFences(markdown), limit));

export const snapOutOfFence = (markdown: string, index: number, side: 'before' | 'after'): number => {
  const inside = findUIFences(markdown).find((fence) => fence.start < index && index < fence.end);
  if (inside === undefined) return index;
  return side === 'before' ? inside.start : inside.end;
};
