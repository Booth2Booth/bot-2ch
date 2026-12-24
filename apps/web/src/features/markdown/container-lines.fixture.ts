import { createHash } from 'node:crypto';
import type { Root } from 'mdast';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { remarkLinearBrackets } from './linear-brackets';
import { remarkLinearConstructs } from './linear-constructs';
import { linearListItem } from './linear-list-item';

/** The tree with its positions, and the HTML. */
export const read = (markdown: string): { readonly tree: Root; readonly html: string } => {
  let tree: Root = { type: 'root', children: [] };
  const capture = () => (root: Root) => {
    tree = structuredClone(root);
  };
  const html = renderToString(
    createElement(Markdown, { remarkPlugins: [remarkGfm, remarkLinearBrackets, remarkLinearConstructs, capture], remarkRehypeOptions: { handlers: { listItem: linearListItem } } }, markdown),
  );
  return { tree, html };
};

export const digest = (texts: readonly string[]): string =>
  createHash('sha256')
    .update(JSON.stringify(texts.map(read)))
    .digest('hex')
    .slice(0, 16);
