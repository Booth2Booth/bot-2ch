import { findUIFences } from '@bot-2ch/domain/ui-spec/fences';
import type { Code, Data, Node, Root, RootContent } from 'mdast';

// A `ui` fence becomes a childless node of its own: mdast-util-to-hast would wrap a renamed `code` in `<pre>`.
// Only a fence the write-side scanner (findUIFences) found in the written body, and also in the parsed text, is drawn:
// that one was validated when it was written. The pre-parse keeps lines, so line numbers match across the two.

type UIFenceData = Data & { readonly hName: 'ui-fence'; readonly hProperties: { readonly spec: string }; readonly hChildren: [] };

export type UIFenceNode = Node & { readonly type: 'uiFence'; readonly data: UIFenceData };

declare module 'mdast' {
  interface RootContentMap {
    uiFence: UIFenceNode;
  }
}

const isUIFence = (node: RootContent): node is Code => node.type === 'code' && node.lang === 'ui' && (node.meta ?? '') === '';

const LINE = /[^\r\n]*(?:\r\n|\n|\r)?/g;

/** Each line's 1-based number with the code-point offset it starts at. */
const lineStarts = function* (markdown: string): Generator<readonly [line: number, points: number]> {
  let points = 0;
  for (const [index, [text]] of Array.from(markdown.matchAll(LINE)).entries()) {
    yield [index + 1, points];
    points = points + Array.from(text).length;
  }
};

/** The 1-based lines (as micromark counts them) where findUIFences finds a fence in `markdown`. */
export const uiFenceLines = (markdown: string): ReadonlySet<number> => {
  const starts = new Set(findUIFences(markdown).map(({ start }) => start));
  return new Set(Array.from(lineStarts(markdown)).flatMap(([line, points]) => (starts.has(points) ? [line] : [])));
};

const isScannedUIFence = (node: RootContent, lines: ReadonlySet<number>): node is Code => isUIFence(node) && lines.has(node.position?.start.line ?? 0);

const toUIFence = (node: Code): UIFenceNode => ({ type: 'uiFence', data: { hName: 'ui-fence', hProperties: { spec: node.value }, hChildren: [] } });

export type RemarkUIFenceOptions = {
  /** uiFenceLines of the body as it was written (and validated), before the pre-parse. */
  readonly writtenLines: ReadonlySet<number>;
};

const bothOf = (a: ReadonlySet<number>, b: ReadonlySet<number>): ReadonlySet<number> => new Set([...a].filter((line) => b.has(line)));

/** remark plugin: each top-level ```ui fence (no meta) that findUIFences finds in the written body and the parsed text renders as `<ui-fence spec="…">`. */
export const remarkUIFence =
  ({ writtenLines }: RemarkUIFenceOptions) =>
  (tree: Root, file: { readonly value: unknown }): Root => {
    const lines = bothOf(writtenLines, uiFenceLines(String(file.value)));
    return { ...tree, children: tree.children.map((node) => (isScannedUIFence(node, lines) ? toUIFence(node) : node)) };
  };
