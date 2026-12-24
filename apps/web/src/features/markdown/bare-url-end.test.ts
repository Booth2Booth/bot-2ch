import type { Construct, Extension } from 'micromark-util-types';
import { cpuTime } from '@bot-2ch/domain/cpu-time.fixture';
import type { Nodes, Root } from 'mdast';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { PluggableList, Processor } from 'unified';
import { describe, expect, it } from 'vitest';
import { remarkBareURLEnd } from './bare-url-end';
import { linkBareURLs } from './bare-url-tree';
import { remarkLinearBrackets } from './linear-brackets';
import { URL_STOPS } from './url-stops';

const parseWith = (plugins: PluggableList, markdown: string): Root => {
  let tree: Root = { type: 'root', children: [] };
  const capture = () => (root: Root) => {
    tree = structuredClone(root);
  };
  renderToString(createElement(Markdown, { remarkPlugins: [...plugins, capture] }, markdown));
  return tree;
};

const PLAIN: PluggableList = [remarkGfm, remarkLinearBrackets];
const ENDED: PluggableList = [remarkGfm, remarkLinearBrackets, remarkBareURLEnd];

const linksOf = (node: Nodes): readonly string[] => {
  if (node.type === 'link') return [node.url];
  return 'children' in node ? node.children.flatMap(linksOf) : [];
};

/** The text of a paragraph, each link as `<url|text>`, strong as `*…*`. */
const show = (node: Nodes): string => {
  switch (node.type) {
    case 'text':
      return node.value;
    case 'link':
      return `<${node.url}|${node.children.map(show).join('')}>`;
    case 'strong':
      return `*${node.children.map(show).join('')}*`;
    default:
      return 'children' in node ? node.children.map(show).join('') : '';
  }
};

const read = (markdown: string): string => show(parseWith(ENDED, markdown));

/** mulberry32, as in pre-parse-differential.test.ts. */
const random = (seed: number) => {
  let a = seed;
  return (): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
};

const mix = (seed: number, pieces: readonly string[]): string => {
  const next = random(seed);
  return Array.from({ length: 1 + Math.floor(next() * 12) }, () => pieces[Math.floor(next() * pieces.length)] ?? '').join('');
};

/** Many times what a linear read of these texts takes. */
const LIMIT_MS = 1000;

const URL_PIECES = [
  'https://e.test',
  'HTTP://e.test/a',
  'www.e.test/b',
  'me@e.test',
  'mailto:me@e.test',
  '/(x)',
  '(',
  ')',
  '.',
  ',',
  '&amp;',
  '&b=1',
  '?',
  '!',
  '_',
  '日本語',
  'ー',
  '[',
  ']',
  ' ',
  'a',
];

describe('remarkBareURLEnd', () => {
  const A = '<https://e.test/a|https://e.test/a>';

  it.each([
    ['https://e.test/a（期限: 12-30）', `${A}（期限: 12-30）`],
    ['https://e.test/a。次の文', `${A}。次の文`],
    ['https://e.test/a、続き', `${A}、続き`],
    ['「https://e.test/a」です', `「${A}」です`],
    ['https://e.test/a　続き', `${A}　続き`],
    ['https://e.test。', '<https://e.test|https://e.test>。'],
    ['https://e.test/a（**太字**）', `${A}（*太字*）`],
    ['**https://e.test/a**（x）', `*${A}*（x）`],
    ['https://e.test/a→https://e.test/a ⇒ 続き', `${A}→${A} ⇒ 続き`],
    ['https://a.test、https://b.test。', '<https://a.test|https://a.test>、<https://b.test|https://b.test>。'],
  ])('ends an http URL: %s', (markdown, expected) => {
    expect(read(markdown)).toBe(expected);
  });

  it.each([
    ['www.e.test/a（x）', '<http://www.e.test/a|www.e.test/a>（x）'],
    ['「www.e.test/a」です', '「<http://www.e.test/a|www.e.test/a>」です'],
    ['、www.a.test、www.b.test。', '、<http://www.a.test|www.a.test>、<http://www.b.test|www.b.test>。'],
    ['me@e.test（x）', '<mailto:me@e.test|me@e.test>（x）'],
    ['「me@e.test」', '「<mailto:me@e.test|me@e.test>」'],
  ])('ends a www. URL and an e-mail address: %s', (markdown, expected) => {
    expect(read(markdown)).toBe(expected);
  });

  // An open `[` stops the tokenizer from linking; the tree pass of remark-gfm links there instead.
  it.each([
    ['[x https://e.test/a。次', `[x ${A}。次`],
    ['[x https://e.test/a（y）、https://e.test/a」z', `[x ${A}（y）、${A}」z`],
    ['[x.mailto:me@e.test。', '[x.mailto:me@e.test。'],
    ['> [x https://e.test/a。次', `[x ${A}。次`],
  ])('ends a URL after an open bracket: %s', (markdown, expected) => {
    expect(read(markdown)).toBe(expected);
  });

  it('leaves whole text nodes between the links', () => {
    const [paragraph] = parseWith(ENDED, '[「x」 https://e.test/a。「次」、').children;
    expect(paragraph).toMatchObject({ children: [{ value: '[「x」 ' }, { type: 'link' }, { value: '。「次」、' }] });
  });

  it.each([
    ['https://e.test/a.）', `${A}.）`],
    ['https://e.test/a?!。', `${A}?!。`],
    ['https://e.test/a&amp;。', `${A}&。`],
    ['https://e.test/?x=1&y。', '<https://e.test/?x=1&y|https://e.test/?x=1&y>。'],
    ['https://e.test/a(b)。', '<https://e.test/a(b)|https://e.test/a(b)>。'],
    ['(https://e.test/a)。', `(${A})。`],
  ])('trims what GFM trims at the end of a URL: %s', (markdown, expected) => {
    expect(read(markdown)).toBe(expected);
  });

  it.each([
    'https://e.test/日本語',
    'https://e.test/サーバー',
    'https://e.test/ジョン・レノン',
    'https://e.test/ｼﾞｮﾝ･ﾚﾉﾝ',
    'https://e.test/Fate／stay_night',
    'https://e.test/…And_Justice‥',
    'https://e.test/a〜b～c',
    'https://e.test/“Heroes”_(album)',
    'https://e.test/佐々木',
    'https://e.test/Ａ１',
    'https://e.test/ｻｰﾊﾞ',
    'https://例え.test/あ',
    'https://e.test/a-b_c~d',
    'https://e.test/L’Équipe',
    'https://e.test/Ａ＆Ｂ',
  ])('keeps %s whole', (url) => {
    expect(read(url)).toBe(`<${url}|${url}>`);
  });

  it.each([
    ['[文（注）](https://e.test/a（b）)', '<https://e.test/a（b）|文（注）>'],
    ['<https://e.test/a（b）>', '<https://e.test/a（b）|https://e.test/a（b）>'],
    ['[https://e.test/a（b）](https://e.test/x)', '<https://e.test/x|https://e.test/a（b）>'],
  ])('leaves a written link alone: %s', (markdown, expected) => {
    expect(read(markdown)).toBe(expected);
  });

  it.each(['[x](https://e.test/a（b）) 。', '[https://e.test/a（b）][r]。\n\n[r]: https://e.test/r', '`https://e.test/a（b）`。', '「[x」、', '「www」', 'a _http://e.test_www.&a1;'])(
    'reads %s as remark-gfm does',
    (markdown) => {
      expect(parseWith(ENDED, markdown)).toEqual(parseWith(PLAIN, markdown));
    },
  );

  it.each(Array.from({ length: 5 }, (_, part) => part * 300))('reads text without a stop as remark-gfm does (300 seeds after %i)', (before) => {
    for (let seed = before + 1; seed <= before + 300; seed = seed + 1) {
      const markdown = mix(seed, [...URL_PIECES, '**', '~~', '`', '\n', '\n\n', '[x](https://e.test)', '<https://e.test>', '◆']);
      expect(parseWith(ENDED, markdown), `seed ${seed}`).toEqual(parseWith(PLAIN, markdown));
    }
  });

  // A space for a stop also changes what else is read: no `_` (emphasis), no leading stop (indented code), and `www.`
  // only after a space (the tokenizer starts it after no punctuation, `,` or `、`).
  it.each(Array.from({ length: 5 }, (_, part) => part * 300))('links what remark-gfm links with a space for each stop (300 seeds after %i)', (before) => {
    for (let seed = before + 1; seed <= before + 300; seed = seed + 1) {
      const markdown = `a${mix(seed, [...URL_PIECES.filter((piece) => piece !== '_').map((piece) => piece.replace(/^www/, ' www')), '（', '）', '。', '、', '→', '　'])}`;
      expect(linksOf(parseWith(ENDED, markdown)), `seed ${seed}: ${markdown}`).toEqual(linksOf(parseWith(PLAIN, markdown.replace(/[（）。、→　]/g, ' '))));
    }
  });

  // `[` leaves the URLs to the tree pass, `a` to the tokenizer.
  const MARKS = ['.', ',', '!', '?', ':', ';', '"', "'", '(', ')', ']', '_', '*', '~', '&', '&amp;', '&a', '&a1;', '-', '<', '>', '}', '|'];
  const STARTS = ['https://', 'http://e.test', 'www.', 'www', 'https://e.test/a', '@', 'me@e', 'mailto:', 'xmpp:', '/', 'a', '1', 'あ', '😀', '\n'];
  it.each(['a ', '[ '].flatMap((head) => Array.from({ length: 5 }, (_, part) => [head, part * 600] as const)))(
    'reads marks around URLs after %j as remark-gfm does (600 seeds after %i)',
    (head, before) => {
      for (let seed = before + 1; seed <= before + 600; seed = seed + 1) {
        const markdown = `${head}${mix(seed, [...STARTS, ...STARTS, ...MARKS, ' '])}${mix(seed + 0.5, MARKS)}${mix(seed, ['a', '', '.'])}`;
        expect(parseWith(ENDED, markdown), `seed ${seed}: ${markdown}`).toEqual(parseWith(PLAIN, markdown));
      }
    },
  );

  const MANY = 20_000;
  const MORE = 100_000;
  const many = (head: string, unit: string, length: number, tail = ''): string => head + unit.repeat(length / unit.length) + tail;
  it.each([
    ...['.', '!', ',', '?', ':', ';', '*', '_', '~', ')', ']', `"'`, '&amp;', `.,!?:;"')]&amp;`].map((marks) => [`a URL and ${marks}`, many('https://e.test/a', marks, MANY, 'x')]),
    ['a domain and .', many('www.e', '.', MANY, 'x')],
    ['a URL, ( and )', `https://e.test/a${many('', '(', MANY)}${many('', ')', MANY, 'x')}`],
    ['a URL and short runs', many('https://e.test/a', '..)x', MANY)],
    ['refused www.', many('', 'www._', MANY)],
    ['refused www. after a bracket', many('[', 'www.-_', MORE)],
    ['refused www. after a letter and a bracket', many('[', 'あwww.a', MORE)],
    ['URLs and stops', many('', 'https://e.test/a、', MANY)],
    ['URLs and stops after a bracket', many('[', 'https://e.test/a..。', MANY)],
    ['marks after a bracket', many('[https://e.test/a', `.,!?)`, MANY, 'x')],
    ['e-mail addresses after a bracket', many('[', 'a@b.1', MANY)],
  ])('keeps the end-of-URL check linear: %s', (_name, markdown = '') => {
    expect(cpuTime(() => parseWith(ENDED, markdown))).toBeLessThan(LIMIT_MS);
  });

  // Found by name: an upgrade that renames one would undo part of this without any other sign.
  it('finds the constructs and the tree pass in the installed remark-gfm', () => {
    let names: readonly (string | undefined)[] = [];
    let passes = 0;
    const look = function (this: Processor): void {
      const data = this.data() as { micromarkExtensions?: Extension[]; fromMarkdownExtensions?: { enter?: object; transforms?: unknown[] }[][] };
      names = (data.micromarkExtensions ?? []).flatMap(({ text }) => Object.values(text ?? {}).flat() as Construct[]).map(({ name }) => name);
      passes = (data.fromMarkdownExtensions ?? []).flat().filter(({ enter, transforms }) => enter !== undefined && 'literalAutolink' in enter && transforms?.length === 1).length;
    };
    parseWith([remarkGfm, look], 'a');
    expect(names).toEqual(expect.arrayContaining(['wwwAutolink', 'protocolAutolink']));
    expect(passes).toBe(1);
  });

  it('replaces only what reads bare URLs', () => {
    const construct = (name: string): Construct => ({ name, tokenize: (_effects, ok) => ok });
    const [email, www, http] = ['emailAutolink', 'wwwAutolink', 'protocolAutolink'].map(construct);
    const flow: Extension = { flow: { 91: construct('flow') } };
    const footnotes = { enter: { gfmFootnoteCall: () => undefined }, transforms: [() => undefined] };
    const autolinks = { enter: { literalAutolink: () => undefined } };
    const data = { micromarkExtensions: [flow, { text: { 104: [email, http], 119: www, 120: undefined } }] as Extension[], fromMarkdownExtensions: [[footnotes, autolinks], {}] as unknown[] };
    remarkBareURLEnd.call({ data: () => data } as unknown as Processor);

    const [first, second] = data.micromarkExtensions;
    expect(first).toBe(flow);
    const kept = [second?.text?.[104], second?.text?.[119]].flat().map((after) => [after?.name, [email, http, www].includes(after)]);
    expect(kept).toEqual([
      ['emailAutolink', true],
      ['protocolAutolink', false],
      ['wwwAutolink', false],
    ]);
    expect(second?.text?.[120]).toEqual([]);
    expect(data.fromMarkdownExtensions).toEqual([[footnotes, { ...autolinks, transforms: [linkBareURLs] }], {}]);
    expect((data.fromMarkdownExtensions[0] as unknown[])[0]).toBe(footnotes);
  });

  it('does nothing where no GFM extension is registered', () => {
    expect(parseWith([remarkBareURLEnd], 'https://e.test/a。')).toEqual(parseWith([], 'https://e.test/a。'));
  });
});

describe('URL_STOPS', () => {
  it.each(Array.from('　、。，．：；？！｡､（）｟｠［］｛｝＜＞｢｣「」『』【】〈〉《》〔〕〖〗〘〙〚〛＂〝〞〟｜※←↑→↓↔↕↖↗↘↙⇐⇑⇒⇓⇔⇕⟵⟶⟷⟸⟹⟺➔➜➝➞➡⬅⬆⬇'))('%s ends a URL, after a bracket too', (stop) => {
    expect(URL_STOPS).toContain(stop);
    expect(linksOf(parseWith(ENDED, `https://e.test/a${stop}b [https://e.test/c${stop}d`))).toEqual(['https://e.test/a', 'https://e.test/c']);
  });
});
