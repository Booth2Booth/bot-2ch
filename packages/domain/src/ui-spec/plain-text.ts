import type { z } from 'zod';

import type { UIKind } from './define-ui-kind';
import { findUIFences } from './fences';
import { UI_KIND_BY_TYPE } from './ui-kinds';
import type { UISpec } from './ui-spec';
import { parseUISpec, type CheckedUIFence } from './validate';

const KINDS: Readonly<Record<string, UIKind<string, z.ZodType>>> = UI_KIND_BY_TYPE;

const BROKEN_SUMMARY = '表示できない spec';

const kindOf = (type: string): UIKind<string, z.ZodType> | undefined => (Object.hasOwn(KINDS, type) ? KINDS[type] : undefined);

// Only runs on parseUISpec output, which is a tree: no element is visited twice.
const summarizeElement = (spec: UISpec, id: string): string => {
  const element = spec.elements[id];
  if (element === undefined) return '';
  const kind = kindOf(element.type);
  if (kind === undefined) return '';
  return kind.summarize(element.props, element.children?.map((child) => summarizeElement(spec, child)) ?? []);
};

export const summarizeUISpec = (spec: UISpec): string => summarizeElement(spec, spec.root);

const oneLine = (summary: string): string => summary.replace(/\s+/g, ' ').trim();

/** The one-line summary of a fence's JSON, or a fixed phrase when it does not pass the checks. */
export const summarizeUISource = (source: string): string => oneLine(parseUISpec(source).match(summarizeUISpec, () => BROKEN_SUMMARY));

// Escaped so a summary such as `x]: url` cannot turn the line into a link reference definition.
const escapeBrackets = (summary: string): string => summary.replace(/[\\[\]]/g, '\\$&');

const replacementOf = (summary: string): string => `[ui: ${escapeBrackets(summary)}]`;

type Range = { readonly start: number; readonly end: number; readonly replacement: string };
type Spliced = { readonly text: string; readonly rest: number };

const spliceStep =
  (codePoints: readonly string[]) =>
  ({ text, rest }: Spliced, range: Range): Spliced => ({ text: `${text}${codePoints.slice(rest, range.start).join('')}${range.replacement}`, rest: range.end });

/** `markdown` with each code-point range, in order and not overlapping, replaced. */
const replaceRanges = (markdown: string, ranges: readonly Range[]): string => {
  const codePoints = Array.from(markdown);
  const { text, rest } = ranges.reduce(spliceStep(codePoints), { text: '', rest: 0 });
  return `${text}${codePoints.slice(rest).join('')}`;
};

export const toPlainText = (markdown: string): string =>
  replaceRanges(
    markdown,
    findUIFences(markdown).map(({ start, end, source }) => ({ start, end, replacement: replacementOf(summarizeUISource(source)) })),
  );

/** toPlainText for a body whose fences checkUIFences already read, without scanning or parsing them again. */
export const toCheckedPlainText = (markdown: string, fences: readonly CheckedUIFence[]): string =>
  replaceRanges(
    markdown,
    fences.map(({ block, spec }) => ({ start: block.start, end: block.end, replacement: replacementOf(oneLine(summarizeUISpec(spec))) })),
  );

export const textCharsOf = (markdown: string): number => Array.from(toPlainText(markdown)).length;

const markdownOfElement = ({ type, props }: UISpec['elements'][string]): string => kindOf(type)?.markdownOf(props) ?? '';

/** The markdown the specs draw (their Text), one element per line, where `>>N` and `@◆trip` are links too. */
export const uiMarkdownOf = (specs: readonly UISpec[]): string =>
  specs
    .flatMap((spec) => Object.values(spec.elements).map(markdownOfElement))
    .filter((markdown) => markdown !== '')
    .join('\n');

/** The text whose `>>N` and `@◆trip` render as links: the body outside its ui fences, then every Text's whole markdown (never a summary). */
export const linkedTextOf = (markdown: string, fences: readonly CheckedUIFence[]): string =>
  `${replaceRanges(
    markdown,
    fences.map(({ block }) => ({ start: block.start, end: block.end, replacement: '' })),
  )}\n${uiMarkdownOf(fences.map(({ spec }) => spec))}`;
