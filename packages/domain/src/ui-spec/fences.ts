export type UIFenceBlock = { readonly start: number; readonly end: number; readonly source: string };

type Line = { readonly text: string; readonly start: number; readonly end: number; readonly next: number };
type OpenFence = { readonly marker: string; readonly isUI: boolean; readonly line: number };

const LINE = /([^\r\n]*)(\r\n|\n|\r|$)/g;
const OPENING = /^ {0,3}(`{3,}|~{3,})(.*)/;
const CLOSING = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
// A list whose content starts at column 4 or later cannot hold a fence indented 0-3, so only these markers matter.
const LIST_ITEM = /^( {0,3})([-*+]|\d[.)])(?:([ \t]+)(?=\S)|[ \t]*$)/;

const toLine = (found: RegExpExecArray): Line => {
  const text = found[1] ?? '';
  return { text, start: found.index, end: found.index + text.length, next: found.index + found[0].length };
};

const splitLines = (markdown: string): readonly Line[] => [...markdown.matchAll(LINE)].map(toLine);

const toOpenFence = (text: string, line: number): OpenFence | undefined => {
  const found = OPENING.exec(text);
  if (found === null) return undefined;
  const marker = found[1] ?? '';
  const info = (found[2] ?? '').trim();
  if (marker[0] === '`' && info.includes('`')) return undefined;
  return { marker, isUI: info === 'ui', line };
};

const closesFence = (text: string, open: OpenFence): boolean => {
  const run = CLOSING.exec(text)?.[1];
  return run !== undefined && run[0] === open.marker[0] && run.length >= open.marker.length;
};

/** Column where the content of a list item starting on this line begins. */
const listContentOffset = (text: string): number | undefined => {
  const found = LIST_ITEM.exec(text);
  if (found === null) return undefined;
  const [, indent = '', marker = '', gap = ''] = found;
  const gapWidth = gap.length >= 1 && gap.length <= 4 ? gap.length : 1;
  return indent.length + marker.length + gapWidth;
};

const indentOf = (text: string): number => text.length - text.trimStart().length;
const isBlank = (text: string): boolean => text.trim() === '';

const codePointIndex = (markdown: string, utf16Index: number): number => Array.from(markdown.slice(0, utf16Index)).length;

type Scan = { readonly open: OpenFence | undefined; readonly listOffset: number; readonly afterText: boolean; readonly found: readonly UIFenceBlock[] };

const closeBlock = (markdown: string, lines: readonly Line[], open: OpenFence, closing: number): UIFenceBlock => {
  const opening = lines[open.line] as Line;
  const last = lines[closing] as Line;
  const sourceEnd = closing - 1 > open.line ? (lines[closing - 1] as Line).end : opening.next;
  return { start: codePointIndex(markdown, opening.start), end: codePointIndex(markdown, last.end), source: markdown.slice(opening.next, sourceEnd) };
};

const stepInFence = (markdown: string, lines: readonly Line[], scan: Scan, open: OpenFence, index: number): Scan => {
  if (!closesFence((lines[index] as Line).text, open)) return scan;
  const found = open.isUI ? [...scan.found, closeBlock(markdown, lines, open, index)] : scan.found;
  return { open: undefined, listOffset: 0, afterText: false, found };
};

const stepOutsideFence = (text: string, scan: Scan, index: number): Scan => {
  const { listOffset, found } = scan;
  if (isBlank(text)) return { ...scan, afterText: false };
  if (listOffset > 0 && indentOf(text) >= listOffset) return { ...scan, afterText: true };
  const item = listContentOffset(text);
  if (item !== undefined) return { open: undefined, listOffset: item, afterText: true, found };
  const opening = toOpenFence(text, index);
  if (listOffset > 0 && scan.afterText && opening === undefined) return scan;
  return { open: opening, listOffset: 0, afterText: opening === undefined, found };
};

const step = (markdown: string, lines: readonly Line[], scan: Scan, index: number): Scan =>
  scan.open === undefined ? stepOutsideFence((lines[index] as Line).text, scan, index) : stepInFence(markdown, lines, scan, scan.open, index);

export const findUIFences = (markdown: string): readonly UIFenceBlock[] => {
  const lines = splitLines(markdown);
  const initial: Scan = { open: undefined, listOffset: 0, afterText: false, found: [] };
  const { open, found } = lines.reduce((scan, _line, index) => step(markdown, lines, scan, index), initial);
  if (open === undefined || !open.isUI) return found;
  const opening = lines[open.line] as Line;
  return [...found, { start: codePointIndex(markdown, opening.start), end: Array.from(markdown).length, source: markdown.slice(opening.next) }];
};

export const snapOutOfFence = (markdown: string, index: number, side: 'before' | 'after'): number => {
  const inside = findUIFences(markdown).find((fence) => fence.start < index && index < fence.end);
  if (inside === undefined) return index;
  return side === 'before' ? inside.start : inside.end;
};
