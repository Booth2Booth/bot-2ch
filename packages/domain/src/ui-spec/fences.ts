export type UIFenceBlock = { readonly start: number; readonly end: number; readonly source: string };

type Line = { readonly text: string; readonly start: number; readonly end: number; readonly next: number };
type OpenFence = { readonly marker: string; readonly isUI: boolean; readonly line: Line };
type Scan = { readonly open: OpenFence | undefined; readonly listOffset: number; readonly afterText: boolean; readonly found: readonly UIFenceBlock[] };

const LINE = /([^\r\n]*)(\r\n|\n|\r)?/g;
const OPENING = /^ {0,3}(`{3,}|~{3,})(.*)/;
const CLOSING = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
// A list whose content starts at column 4 or later cannot hold a fence indented 0-3, so only these markers matter.
const LIST_ITEM = /^( {0,3})([-*+]|\d[.)])(?:([ \t]+)(?=\S)|[ \t]*$)/;
const THEMATIC_BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const TRAILING_BREAK = /(\r\n|\n|\r)$/;

const toLine = (found: RegExpExecArray): Line => {
  const text = found[1] ?? '';
  return { text, start: found.index, end: found.index + text.length, next: found.index + found[0].length };
};

const splitLines = (markdown: string): readonly Line[] => [...markdown.matchAll(LINE)].map(toLine);

const openingOf = (text: string): Omit<OpenFence, 'line'> | undefined => {
  const found = OPENING.exec(text);
  if (found === null) return undefined;
  const marker = found[1] ?? '';
  const info = (found[2] ?? '').trim();
  if (marker[0] === '`' && info.includes('`')) return undefined;
  return { marker, isUI: info === 'ui' };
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

const codePointIndex = (markdown: string, utf16Index: number): number => Array.from(markdown.slice(0, utf16Index)).length;

const toBlock = (markdown: string, open: OpenFence, closing: Line): UIFenceBlock => ({
  start: codePointIndex(markdown, open.line.start),
  end: codePointIndex(markdown, closing.end),
  source: markdown.slice(open.line.next, closing.start).replace(TRAILING_BREAK, ''),
});

const stepInFence = (markdown: string, scan: Scan, open: OpenFence, line: Line): Scan => {
  if (!closesFence(line.text, open)) return scan;
  const found = open.isUI ? [...scan.found, toBlock(markdown, open, line)] : scan.found;
  return { ...scan, open: undefined, listOffset: 0, found };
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
  if (item !== undefined) return { open: undefined, listOffset: item, afterText: true, found: scan.found };
  const opening = openingOf(line.text);
  return { ...scan, open: opening === undefined ? undefined : { ...opening, line }, listOffset: 0 };
};

const step = (markdown: string, scan: Scan, line: Line): Scan => (scan.open === undefined ? stepOutsideFence(scan, line) : stepInFence(markdown, scan, scan.open, line));

export const findUIFences = (markdown: string): readonly UIFenceBlock[] => {
  const initial: Scan = { open: undefined, listOffset: 0, afterText: false, found: [] };
  const { open, found } = splitLines(markdown).reduce((scan, line) => step(markdown, scan, line), initial);
  if (open === undefined || !open.isUI) return found;
  return [...found, { start: codePointIndex(markdown, open.line.start), end: Array.from(markdown).length, source: markdown.slice(open.line.next) }];
};

export const snapOutOfFence = (markdown: string, index: number, side: 'before' | 'after'): number => {
  const inside = findUIFences(markdown).find((fence) => fence.start < index && index < fence.end);
  if (inside === undefined) return index;
  return side === 'before' ? inside.start : inside.end;
};
