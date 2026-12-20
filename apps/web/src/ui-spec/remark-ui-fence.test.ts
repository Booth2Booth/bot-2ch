import { findUIFences } from '@bot-2ch/domain/ui-spec/fences';
import { UI_FENCE_CASES } from '@bot-2ch/domain/ui-spec/fences.cases';
import { toPlainText } from '@bot-2ch/domain/ui-spec/plain-text';
import type { Code, Root, RootContent } from 'mdast';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import Markdown from 'react-markdown';
import { describe, expect, it } from 'vitest';
import { prepareMarkdown } from '../features/markdown/pre-parse';
import { remarkPluginsWithUI } from '../features/markdown/post-markdown';
import { remarkUIFence, uiFenceLines } from './remark-ui-fence';

const code = (lang: string | null, meta: string | null, value = '{"root":"a"}', line = 1): Code => ({
  type: 'code',
  lang,
  meta,
  value,
  position: { start: { line, column: 1 }, end: { line: line + 2, column: 4 } },
});
const root = (...children: RootContent[]): Root => ({ type: 'root', children });
const uiFence = (spec: string): RootContent => ({ type: 'uiFence', data: { hName: 'ui-fence', hProperties: { spec }, hChildren: [] } });
/** The parsed text: a ui fence the scanner finds on line 1. */
const FENCE_TEXT = { value: '```ui\n{"root":"a"}\n```' };
/** The plugin on a body whose written text and parsed text are the same. */
const run = (tree: Root, file: { readonly value: string }): Root => remarkUIFence({ writtenLines: uiFenceLines(file.value) })(tree, file);

/** The mdast react-markdown builds for a post body (its pre-parse and remark plugins). */
const parse = (markdown: string): Root => {
  let tree: Root = root();
  const capture = () => (parsed: Root) => {
    tree = structuredClone(parsed);
  };
  renderToString(createElement(Markdown, { remarkPlugins: [...remarkPluginsWithUI(markdown), capture] }, prepareMarkdown(markdown)));
  return tree;
};

const countUIFences = (tree: Root): number => tree.children.filter((node) => node.type === 'uiFence').length;

describe('remarkUIFence', () => {
  it('turns a root `ui` code block into a ui-fence element carrying the source as spec', () => {
    expect(run(root(code('ui', null, '{"a":1}')), FENCE_TEXT)).toEqual(root(uiFence('{"a":1}')));
  });

  it('accepts an empty meta as no meta', () => {
    expect(run(root(code('ui', '')), FENCE_TEXT)).toEqual(root(uiFence('{"root":"a"}')));
  });

  it('leaves a `ui` code block with a meta as code', () => {
    expect(run(root(code('ui', 'foo')), FENCE_TEXT)).toEqual(root(code('ui', 'foo')));
  });

  it('leaves other languages and no language as code', () => {
    expect(run(root(code('json', null), code(null, null)), FENCE_TEXT)).toEqual(root(code('json', null), code(null, null)));
  });

  it('leaves a `ui` code block below the root (in a quote) as code', () => {
    const quoted = root({ type: 'blockquote', children: [code('ui', null)] });
    expect(run(quoted, FENCE_TEXT)).toEqual(quoted);
  });

  it('leaves a root `ui` code block the scanner did not find as code', () => {
    expect(run(root(code('ui', null, '{}', 2)), FENCE_TEXT)).toEqual(root(code('ui', null, '{}', 2)));
    expect(run(root(code('ui', null)), { value: '' })).toEqual(root(code('ui', null)));
  });

  it('draws only a fence found both in the written body and in the parsed text', () => {
    const fence = root(code('ui', null));
    expect(remarkUIFence({ writtenLines: new Set() })(fence, FENCE_TEXT)).toEqual(fence);
    expect(remarkUIFence({ writtenLines: new Set([1]) })(fence, { value: '' })).toEqual(fence);
    expect(remarkUIFence({ writtenLines: new Set([1]) })(fence, FENCE_TEXT)).toEqual(root(uiFence('{"root":"a"}')));
  });

  it('leaves a code block without a position as code', () => {
    const { position: _position, ...unplaced } = code('ui', null);
    expect(run(root(unplaced), FENCE_TEXT)).toEqual(root(unplaced));
  });

  it('keeps the other nodes and their order', () => {
    const before: RootContent = { type: 'paragraph', children: [{ type: 'text', value: 'before' }] };
    const after: RootContent = { type: 'thematicBreak' };
    const text = { value: 'before\n```ui\nx\n```\n***\n```ui\ny\n```' };
    expect(run(root(before, code('ui', null, 'x', 2), after, code('ui', null, 'y', 6)), text)).toEqual(root(before, uiFence('x'), after, uiFence('y')));
  });
});

describe('uiFenceLines', () => {
  it('numbers lines as micromark does, across CRLF, lone CR and astral characters', () => {
    expect(uiFenceLines('😀\r\n```ui\r\n{}\r\n```\r\n\r😀\r```ui\r{}\r```')).toEqual(new Set([2, 7]));
    expect(uiFenceLines('😀😀\n```ui\n{}\n```')).toEqual(new Set([2]));
    expect(uiFenceLines('no fence')).toEqual(new Set());
  });

  it('draws the same fences remark finds on those lines', () => {
    const markdown = '😀\r\n```ui\r\n{"root":"a"}\r\n```\r\n\r😀\r```ui\r{"root":"a"}\r```';
    expect(countUIFences(parse(markdown))).toBe(2);
  });
});

describe('remarkUIFence in the post pipeline', () => {
  describe('agrees with the write-side scanner (UI_FENCE_CASES)', () => {
    it.each(UI_FENCE_CASES)('$name', ({ markdown, fences, rendered }) => {
      expect(countUIFences(parse(markdown))).toBe(rendered);
      expect(rendered).toBeLessThanOrEqual(fences);
    });
  });

  // Shapes where remark reads a top-level ui fence the scanner misses (micromark's lazy lines and GFM tables).
  it.each([
    'x\n<custom>\n| - |\n<pre>\n\n```ui\n{"root":"a"}\n```',
    '-->\n</pre>\n| - |\n<pre>\n\n```ui\n{"root":"a"}\n```',
    '1. a\n<custom>\n<custom x="1">\n```ui\u00a0\n\n```ui\n{"root":"a"}\n```',
    '2) b\n<custom x="1">\n<custom x="1">\n# h\n   ```\n\n```ui\n{"root":"a"}\n```',
    '> - a\n<custom>\n</pre>\n<!--\n\n```ui\n{"root":"a"}\n```',
    'x\n<span>\n| - |\n<pre>\n\n```ui\n{"root":"a"}\n```',
  ])('draws a ui fence only the parser sees as a code block: %j', (markdown) => {
    const tree = parse(markdown);
    expect(findUIFences(markdown)).toHaveLength(0);
    expect(countUIFences(tree)).toBe(0);
    expect(tree.children.some((node) => node.type === 'code' && node.lang === 'ui')).toBe(true);
  });

  it('draws no fence that sits in a list in the written body, even when the pre-parse moves it to the top level', () => {
    const markdown = `${'*a* '.repeat(128)}\n\n* item\n\n  \`\`\`ui\n  {"root":"a"}\n  \`\`\``;
    expect(findUIFences(markdown)).toHaveLength(0);
    expect(findUIFences(prepareMarkdown(markdown))).toHaveLength(1);
    expect(countUIFences(parse(markdown))).toBe(0);
  });

  it('keeps line numbers after a leading BOM: a later fence is drawn, a fence glued to the BOM is not (the scanner does not see it)', () => {
    expect(countUIFences(parse('\uFEFFtext\n\n```ui\n{"root":"a"}\n```'))).toBe(1);
    expect(findUIFences('\uFEFF```ui\n{"root":"a"}\n```')).toHaveLength(0);
    expect(countUIFences(parse('\uFEFF```ui\n{"root":"a"}\n```'))).toBe(0);
  });

  it('never draws more fences than the scanner finds, over a seeded sample', () => {
    const vocab = [
      '',
      'text',
      '- a',
      '-\ta',
      '1. a',
      '2) b',
      '* * *',
      '===',
      '# h',
      '> q',
      '>q',
      '> ```',
      '  b',
      '    d',
      '<div>',
      '<custom>',
      '<custom x="1">',
      '<span>',
      '<!--',
      '-->',
      '<pre>',
      '</pre>',
      '<?x',
      '?>',
      '```',
      '~~~',
      '  ```',
      '```ui',
      '  ```ui',
      '| - |',
      '{"root":"a"}',
      '- ```ui',
    ];
    let seed = 20261220;
    const next = (): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed / 4294967296;
    };
    const pick = (): string => vocab[Math.floor(next() * vocab.length)] ?? '';
    const samples = Array.from({ length: 300 }, () => [...Array.from({ length: 2 + Math.floor(next() * 5) }, pick), '```ui\n{"root":"a"}\n```'].join('\n'));
    expect(samples.filter((markdown) => countUIFences(parse(markdown)) > findUIFences(markdown).length)).toEqual([]);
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
