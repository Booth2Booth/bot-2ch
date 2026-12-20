import { UI_FENCE_CASES } from '@bot-2ch/domain/ui-spec/fences.cases';
import { toPlainText } from '@bot-2ch/domain/ui-spec/plain-text';
import type { Code, Root, RootContent } from 'mdast';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import Markdown from 'react-markdown';
import { describe, expect, it } from 'vitest';
import { prepareMarkdown } from '../features/markdown/pre-parse';
import { REMARK_PLUGINS_WITH_UI } from '../features/markdown/post-markdown';
import { remarkUIFence } from './remark-ui-fence';

const code = (lang: string | null, meta: string | null, value = '{"root":"a"}'): Code => ({ type: 'code', lang, meta, value });
const root = (...children: RootContent[]): Root => ({ type: 'root', children });
const uiFence = (spec: string): RootContent => ({ type: 'uiFence', data: { hName: 'ui-fence', hProperties: { spec }, hChildren: [] } });

/** The mdast react-markdown builds for a post body (its pre-parse and remark plugins). */
const parse = (markdown: string): Root => {
  let tree: Root = root();
  const capture = () => (parsed: Root) => {
    tree = structuredClone(parsed);
  };
  renderToString(createElement(Markdown, { remarkPlugins: [...REMARK_PLUGINS_WITH_UI, capture] }, prepareMarkdown(markdown)));
  return tree;
};

const countUIFences = (tree: Root): number => tree.children.filter((node) => node.type === 'uiFence').length;

describe('remarkUIFence', () => {
  it('turns a root `ui` code block into a ui-fence element carrying the source as spec', () => {
    expect(remarkUIFence()(root(code('ui', null, '{"a":1}')))).toEqual(root(uiFence('{"a":1}')));
  });

  it('accepts an empty meta as no meta', () => {
    expect(remarkUIFence()(root(code('ui', '')))).toEqual(root(uiFence('{"root":"a"}')));
  });

  it('leaves a `ui` code block with a meta as code', () => {
    expect(remarkUIFence()(root(code('ui', 'foo')))).toEqual(root(code('ui', 'foo')));
  });

  it('leaves other languages and no language as code', () => {
    expect(remarkUIFence()(root(code('json', null), code(null, null)))).toEqual(root(code('json', null), code(null, null)));
  });

  it('leaves a `ui` code block below the root (in a quote) as code', () => {
    const quoted = root({ type: 'blockquote', children: [code('ui', null)] });
    expect(remarkUIFence()(quoted)).toEqual(quoted);
  });

  it('keeps the other nodes and their order', () => {
    const before: RootContent = { type: 'paragraph', children: [{ type: 'text', value: 'before' }] };
    const after: RootContent = { type: 'thematicBreak' };
    expect(remarkUIFence()(root(before, code('ui', null, 'x'), after, code('ui', null, 'y')))).toEqual(root(before, uiFence('x'), after, uiFence('y')));
  });

  describe('agrees with the write-side scanner (UI_FENCE_CASES)', () => {
    it.each(UI_FENCE_CASES)('$name', ({ markdown, fences, rendered }) => {
      expect(countUIFences(parse(markdown))).toBe(rendered);
      expect(rendered).toBeLessThanOrEqual(fences);
    });
  });
});

describe('the plain text of a fence', () => {
  it('stays a paragraph when a summary reads like a link reference definition', () => {
    const spec = { root: 't', elements: { t: { type: 'Text', props: { markdown: 'x]: https://example.com' } } } };
    const tree = parse(toPlainText(`\`\`\`ui\n${JSON.stringify(spec)}\n\`\`\``));

    expect(tree.children.map((node) => node.type)).toEqual(['paragraph']);
    expect(tree.children[0]).toMatchObject({ children: [{ type: 'text', value: '[ui: x]: ' }, { type: 'link' }, { type: 'text', value: ']' }] });
  });
});
