import type { Code, Data, Node, Root, RootContent } from 'mdast';

// A `ui` fence becomes a childless node of its own: mdast-util-to-hast would wrap a renamed `code` in `<pre>`.
// Only root children count, the same rule the write-side scanner (findUIFences) checks.

type UIFenceData = Data & { readonly hName: 'ui-fence'; readonly hProperties: { readonly spec: string }; readonly hChildren: [] };

export type UIFenceNode = Node & { readonly type: 'uiFence'; readonly data: UIFenceData };

declare module 'mdast' {
  interface RootContentMap {
    uiFence: UIFenceNode;
  }
}

const isUIFence = (node: RootContent): node is Code => node.type === 'code' && node.lang === 'ui' && (node.meta ?? '') === '';

const toUIFence = (node: Code): UIFenceNode => ({ type: 'uiFence', data: { hName: 'ui-fence', hProperties: { spec: node.value }, hChildren: [] } });

/** remark plugin: each top-level ```ui fence (no meta) renders as `<ui-fence spec="…">`. */
export const remarkUIFence =
  () =>
  (tree: Root): Root => ({ ...tree, children: tree.children.map((node) => (isUIFence(node) ? toUIFence(node) : node)) });
