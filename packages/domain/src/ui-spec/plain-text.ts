import type { z } from 'zod';

import type { UIKind } from './define-ui-kind';
import { findUIFences, type UIFenceBlock } from './fences';
import { UI_KIND_BY_TYPE } from './ui-kinds';
import type { UISpec } from './ui-spec';
import { parseUISpec } from './validate';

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

const replacementOf = ({ source }: UIFenceBlock): string => `[ui: ${summarizeUISource(source)}]`;

export const toPlainText = (markdown: string): string => {
  const codePoints = Array.from(markdown);
  const { text, rest } = findUIFences(markdown).reduce((acc, fence) => ({ text: `${acc.text}${codePoints.slice(acc.rest, fence.start).join('')}${replacementOf(fence)}`, rest: fence.end }), {
    text: '',
    rest: 0,
  });
  return `${text}${codePoints.slice(rest).join('')}`;
};

export const textCharsOf = (markdown: string): number => Array.from(toPlainText(markdown)).length;
