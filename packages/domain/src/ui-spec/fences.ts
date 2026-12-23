import { decodeInfoString } from './info-string';

export type UIFenceBlock = { readonly start: number; readonly end: number; readonly source: string };

/** `start` / `next` are UTF-16 indexes; `points` is the code-point index of `start`. */
type Line = { readonly text: string; readonly start: number; readonly next: number; readonly points: number };
type OpenFence = { readonly marker: string; readonly isUI: boolean; readonly line: Line };
/**
 * `html`: the line that ends the HTML block the scan is in. `listFence`: the marker of a fence open inside the list item.
 * `afterText`: a paragraph can go on at the next line; `quoted` (read only with afterText): it is a block quote's, so it goes on only lazily.
 */
type Scan = {
  readonly open: OpenFence | undefined;
  readonly html: RegExp | undefined;
  readonly listOffset: number;
  readonly listFence: string | undefined;
  readonly afterText: boolean;
  readonly quoted: boolean;
};
type Step = { readonly scan: Scan; readonly block: UIFenceBlock | undefined };

const LINE = /([^\r\n]*)(\r\n|\n|\r)?/g;
const OPENING = /^ {0,3}(`{3,}|~{3,})(.*)/;
const CLOSING = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
// A list whose content starts at column 4 or later cannot hold a fence indented 0-3, so only these markers matter.
const LIST_ITEM = /^( {0,3})([-*+]|\d[.)])(?:([ \t]+)(?=[^ \t])|[ \t]*$)/;
const THEMATIC_BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const TRAILING_BREAK = /(\r\n|\n|\r)$/;
// CommonMark whitespace in these places is only spaces and tabs (a no-break space is text).
const NOT_SPACE = /[^ \t]/;
const BLANK = /^[ \t]*$/;
const TAB_STOP = 4;
const BLOCK_QUOTE = /^ {0,3}>/;
const BLOCK_QUOTE_MARKER = /^ {0,3}> ?/;
const INDENTED_CODE = 4;
const ATX_HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/;
// HTML block starts 1-6 with the line that ends each (micromark's htmlRawNames / htmlBlockNames).
const HTML_BLOCK_NAMES =
  'address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul';
const HTML_BLOCKS: readonly (readonly [start: RegExp, end: RegExp])[] = [
  [/^ {0,3}<(?:pre|script|style|textarea)(?:[ \t>]|$)/i, /<\/(?:pre|script|style|textarea)>/i],
  [/^ {0,3}<!--/, /-->/],
  [/^ {0,3}<\?/, /\?>/],
  [/^ {0,3}<![A-Za-z]/, />/],
  [/^ {0,3}<!\[CDATA\[/, /\]\]>/],
  [new RegExp(`^ {0,3}</?(?:${HTML_BLOCK_NAMES})(?:[ \\t>]|/>|$)`, 'i'), BLANK],
];
// The 7th start: one complete open or closing tag alone on the line. It cannot interrupt a paragraph.
const ATTRIBUTE = String.raw`[ \t]+[A-Za-z_:][\w.:-]*(?:[ \t]*=[ \t]*(?:[^ \t"'=<>${'`'}]+|'[^']*'|"[^"]*"))?`;
const HTML_TAG_LINE = new RegExp(String.raw`^ {0,3}(?:<[A-Za-z][A-Za-z0-9-]*(?:${ATTRIBUTE})*[ \t]*/?>|</[A-Za-z][A-Za-z0-9-]*[ \t]*>)[ \t]*$`);

const codePointLength = (text: string): number => Array.from(text).length;

const toLine = (found: RegExpExecArray, points: number): Line => {
  const text = found[1] ?? '';
  return { text, start: found.index, next: found.index + found[0].length, points };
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

const isSpace = (char: string): boolean => char === ' ' || char === '\t';

/** Without the spaces and tabs at its ends. A `[ \t]+$` regex would retry from every space inside: quadratic. */
const trimSpace = (text: string): string => {
  const chars = text.split('');
  return text.slice(0, chars.findLastIndex((char) => !isSpace(char)) + 1).replace(/^[ \t]+/, '');
};

const openingOf = (text: string): Omit<OpenFence, 'line'> | undefined => {
  const found = OPENING.exec(text);
  if (found === null) return undefined;
  const marker = found[1] ?? '';
  const info = trimSpace(found[2] ?? '');
  if (marker[0] === '`' && info.includes('`')) return undefined;
  return { marker, isUI: decodeInfoString(info) === 'ui' };
};

const closesFenceOf = (text: string, marker: string): boolean => {
  const run = CLOSING.exec(text)?.[1];
  return run !== undefined && run[0] === marker[0] && run.length >= marker.length;
};

/** The column that spaces and tabs starting at `column` reach (a tab moves to the next multiple of four). */
const columnAfter = (space: string, column: number): number => Array.from(space).reduce((at, char) => (char === '\t' ? at + TAB_STOP - (at % TAB_STOP) : at + 1), column);

/** Column where the content of a list item starting on this line begins. */
const listContentOffset = (text: string): number | undefined => {
  const found = LIST_ITEM.exec(text);
  if (found === null || THEMATIC_BREAK.test(text)) return undefined;
  const [, indent = '', marker = '', gap = ''] = found;
  const markerEnd = indent.length + marker.length;
  const gapWidth = columnAfter(gap, markerEnd) - markerEnd;
  return markerEnd + (gapWidth === 0 || gapWidth > TAB_STOP ? 1 : gapWidth);
};

// Only called on lines that are not blank, so a character other than a space or a tab is always found.
const indentOf = (text: string): number => columnAfter(text.slice(0, text.search(NOT_SPACE)), 0);
const isBlank = (text: string): boolean => BLANK.test(text);

/** The line that ends the HTML block this line starts; after text, only the starts that interrupt a paragraph count. */
const htmlBlockEnd = (text: string, afterText: boolean): RegExp | undefined => {
  const found = HTML_BLOCKS.find(([start]) => start.test(text))?.[1];
  if (found !== undefined || afterText) return found;
  return HTML_TAG_LINE.test(text) ? BLANK : undefined;
};

/** Whether a paragraph goes on after this line: not after a heading or a break. */
const continuesText = (text: string, afterText: boolean): boolean => !ATX_HEADING.test(text) && !THEMATIC_BREAK.test(text) && !(afterText && SETEXT_UNDERLINE.test(text));

/** A block that ends a paragraph, so the line cannot continue a list item lazily. */
const interruptsParagraph = (text: string): boolean =>
  listContentOffset(text) !== undefined || openingOf(text) !== undefined || THEMATIC_BREAK.test(text) || BLOCK_QUOTE.test(text) || ATX_HEADING.test(text) || htmlBlockEnd(text, true) !== undefined;

const toBlock = (markdown: string, open: OpenFence, closing: Line): UIFenceBlock => ({
  start: open.line.points,
  end: closing.points + codePointLength(closing.text),
  source: markdown.slice(open.line.next, closing.start).replace(TRAILING_BREAK, ''),
});

const stepInFence = (markdown: string, scan: Scan, open: OpenFence, line: Line): Step => {
  if (!closesFenceOf(line.text, open.marker)) return { scan, block: undefined };
  return { scan: { ...scan, open: undefined, listOffset: 0, afterText: false }, block: open.isUI ? toBlock(markdown, open, line) : undefined };
};

const insideList = (scan: Scan, text: string): boolean => scan.listOffset > 0 && indentOf(text) >= scan.listOffset;
const lazyInList = (scan: Scan, text: string): boolean => scan.listOffset > 0 && scan.afterText && !interruptsParagraph(text);

/** Whether a line in a list item leaves a paragraph open (a fence, heading, break or HTML block takes no lazy line). */
const leavesParagraph = (content: string, afterText: boolean): boolean =>
  !isBlank(content) && openingOf(content) === undefined && htmlBlockEnd(content, afterText) === undefined && continuesText(content, afterText);

/** A top-level text line: indented code and a quote's fence or heading leave no paragraph; a lazy line keeps a quote's. */
const topLevelText = (scan: Scan, text: string): Scan => {
  if (!scan.afterText && indentOf(text) >= INDENTED_CODE) return { ...scan, listOffset: 0, afterText: false };
  const marker = BLOCK_QUOTE_MARKER.exec(text);
  if (marker !== null) return { ...scan, listOffset: 0, afterText: leavesParagraph(text.slice(marker[0].length), false), quoted: true };
  const lazy = scan.afterText && scan.quoted;
  return { ...scan, listOffset: 0, afterText: continuesText(text, scan.afterText && !lazy), quoted: lazy };
};

/** The text of a line inside a list item, with the item's indent taken off. */
const itemContent = (text: string, listOffset: number): string => ' '.repeat(indentOf(text) - listOffset) + text.slice(text.search(NOT_SPACE));

/** A line inside a list item: it may open or close a fence of the item, which takes no lazy line. */
const stepInsideList = (scan: Scan, text: string): Scan => {
  const content = itemContent(text, scan.listOffset);
  if (scan.listFence !== undefined) return { ...scan, listFence: closesFenceOf(content, scan.listFence) ? undefined : scan.listFence, afterText: false };
  return { ...scan, listFence: openingOf(content)?.marker, afterText: leavesParagraph(content, scan.afterText) };
};

const stepListItem = (scan: Scan, offset: number, text: string): Scan => {
  const content = text.replace(LIST_ITEM, '');
  return { ...scan, listOffset: offset, listFence: openingOf(content)?.marker, afterText: leavesParagraph(content, false) };
};

const stepInHTML = (scan: Scan, html: RegExp, text: string): Scan => (html.test(text) ? { ...scan, html: undefined, afterText: false } : scan);

/** A top-level line that is no list: it opens a fence or an HTML block, or is text. */
const stepTopLevel = (scan: Scan, line: Line): Scan => {
  const opening = openingOf(line.text);
  if (opening !== undefined) return { ...scan, open: { ...opening, line }, listOffset: 0 };
  const html = htmlBlockEnd(line.text, scan.afterText);
  if (html !== undefined) return stepInHTML({ ...scan, html, listOffset: 0 }, html, line.text);
  return topLevelText(scan, line.text);
};

const stepOutsideFence = (scan: Scan, line: Line): Scan => {
  if (scan.html !== undefined) return stepInHTML(scan, scan.html, line.text);
  if (isBlank(line.text)) return { ...scan, afterText: false };
  if (insideList(scan, line.text)) return stepInsideList(scan, line.text);
  if (lazyInList(scan, line.text)) return { ...scan, afterText: true };
  const item = listContentOffset(line.text);
  if (item !== undefined) return stepListItem(scan, item, line.text);
  return stepTopLevel(scan, line);
};

const step = (markdown: string, scan: Scan, line: Line): Step => (scan.open === undefined ? { scan: stepOutsideFence(scan, line), block: undefined } : stepInFence(markdown, scan, scan.open, line));

const unclosedBlock = (markdown: string, open: OpenFence | undefined, points: number): UIFenceBlock | undefined =>
  open?.isUI === true ? { start: open.line.points, end: points, source: markdown.slice(open.line.next).replace(TRAILING_BREAK, '') } : undefined;

// LINE always ends with an empty match at the end of the text, so the last line's offset is the length in code points.
const scanFences = function* (markdown: string): Generator<UIFenceBlock> {
  let scan: Scan = { open: undefined, html: undefined, listOffset: 0, listFence: undefined, afterText: false, quoted: false };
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
