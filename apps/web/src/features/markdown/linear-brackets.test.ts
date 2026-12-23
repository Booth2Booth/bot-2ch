import type { Construct, Extension, State, Token, TokenizeContext } from 'micromark-util-types';
import type { Root } from 'mdast';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { PluggableList, Processor } from 'unified';
import { describe, expect, it, vi } from 'vitest';
import { createNearest, linearBrackets, remarkLinearBrackets } from './linear-brackets';

const parseWith = (plugins: PluggableList, markdown: string): Root => {
  let tree: Root = { type: 'root', children: [] };
  const capture = () => (root: Root) => {
    tree = structuredClone(root);
  };
  renderToString(createElement(Markdown, { remarkPlugins: [...plugins, capture] }, markdown));
  return tree;
};

const PIECES = [
  '[',
  ']',
  '![',
  '(',
  ')',
  '[^a]',
  '![^a]',
  '[^b',
  '[x](https://e.test)',
  '<https://e.test>',
  '<b>',
  '`]`',
  '`',
  '\\[',
  '\\a',
  'www.e.test',
  'https://e.test/[a]',
  'me@e.test',
  ' ',
  ' ',
  'a',
  '*',
  '~~',
  '\n',
  '\n\n',
];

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

const mix = (seed: number): string => {
  const next = random(seed);
  const body = Array.from({ length: 1 + Math.floor(next() * 40) }, () => PIECES[Math.floor(next() * PIECES.length)] ?? '').join('');
  return `${body}\n\n[^a]: note\n\n[x]: https://e.test/x`;
};

describe('remarkLinearBrackets', () => {
  // 3,000 documents in ten tests: a busy machine must not run one test past its time limit.
  it.each(Array.from({ length: 10 }, (_, part) => part * 300))('reads the same document as remark-gfm alone (300 seeds after %i)', (before) => {
    for (let seed = before + 1; seed <= before + 300; seed = seed + 1) {
      const markdown = mix(seed);
      expect(parseWith([remarkGfm, remarkLinearBrackets], markdown), `seed ${seed}`).toEqual(parseWith([remarkGfm], markdown));
    }
  });

  it.each([
    ['a footnote call after an image marker', 'x![^a] y\n\n[^a]: note'],
    ['a footnote label of 999 characters', `x![^${'a'.repeat(998)}] y\n\n[^${'a'.repeat(998)}]: note`],
    ['a link in a link text', '[www.e.test me@e.test https://e.test](https://e.test/x) www.e.test'],
    ['an autolink after a closed bracket', '[a] www.e.test [b] me@e.test'],
  ])('keeps %s', (_name, markdown) => {
    expect(parseWith([remarkGfm, remarkLinearBrackets], markdown)).toEqual(parseWith([remarkGfm], markdown));
  });

  // Constructs are found by name: an upgrade that renames one would leave its walk quadratic without any other sign.
  it('finds every construct it guards in the installed remark-gfm', () => {
    let extensions: Extension[] = [];
    const read = function (this: Processor): void {
      const data = this.data() as { micromarkExtensions?: Extension[] };
      extensions = data.micromarkExtensions ?? [];
    };
    parseWith([remarkGfm, read], 'a');
    const names = extensions
      .flatMap((extension) => ('extensions' in extension ? (extension.extensions as Extension[]) : [extension]))
      .flatMap((extension) => Object.values(extension.text ?? {}))
      .flat()
      .map((construct) => construct?.name);

    for (const name of ['emailAutolink', 'wwwAutolink', 'protocolAutolink', 'gfmPotentialFootnoteCall']) expect(names).toContain(name);
  });

  it('replaces the constructs that remark-gfm registered', () => {
    const tokenize = vi.fn<Construct['tokenize']>();
    const data: { micromarkExtensions?: Extension[] } = { micromarkExtensions: [{ text: { 93: { name: 'gfmPotentialFootnoteCall', tokenize } } }] };
    remarkLinearBrackets.call({ data: () => data } as unknown as Processor);

    const [construct] = [data.micromarkExtensions?.[0]?.text?.[93] ?? []].flat();
    expect(construct?.name).toBe('gfmPotentialFootnoteCall');
    expect(construct?.tokenize).not.toBe(tokenize);
  });

  it('does nothing where no GFM extension is registered', () => {
    expect(parseWith([remarkLinearBrackets], '[a](https://e.test) www.e.test')).toEqual(parseWith([], '[a](https://e.test) www.e.test'));
  });
});

// The guarded construct makes the same decision itself, only slowly: whether it is asked at all is what the guard changes.
describe('linearBrackets', () => {
  type Label = { readonly type: string; readonly _balanced?: boolean; readonly end?: { readonly offset: number } };
  const OK: State = () => undefined;
  const NOK: State = () => undefined;

  const asks = (name: string | undefined, tokens: readonly Label[], offset = 0): boolean => {
    const tokenize = vi.fn<Construct['tokenize']>(() => OK);
    const text = linearBrackets({ text: { 93: { ...(name === undefined ? {} : { name }), tokenize } } }).text;
    const [construct] = [text?.[93] ?? []].flat();
    const context = { events: tokens.map((token) => ['exit', token, undefined]), now: () => ({ offset }) } as unknown as TokenizeContext;
    const state = construct?.tokenize.call(context, undefined as never, OK, NOK);
    const asked = tokenize.mock.calls.length === 1;
    expect(state).toBe(asked ? OK : NOK);
    if (asked) expect([tokenize.mock.contexts[0], tokenize.mock.calls[0]]).toEqual([context, [undefined, OK, NOK]]);
    return asked;
  };

  describe.each(['emailAutolink', 'wwwAutolink', 'protocolAutolink'])('%s', (name) => {
    it.each<[string, readonly Label[], boolean]>([
      ['an open [', [{ type: 'labelLink' }, { type: 'data' }], false],
      ['an open ![', [{ type: 'labelImage' }, { type: 'data' }], false],
      ['a closed [', [{ type: 'labelLink', _balanced: true }], true],
      ['a closed [ inside an open one', [{ type: 'labelLink' }, { type: 'labelLink', _balanced: true }], false],
      ['no bracket', [{ type: 'data' }], true],
    ])('after %s', (_name, tokens, asked) => {
      expect(asks(name, tokens)).toBe(asked);
    });
  });

  describe('gfmPotentialFootnoteCall', () => {
    const start: Label = { type: 'labelImage', _balanced: true, end: { offset: 10 } };

    it.each<[string, readonly Label[], number, boolean]>([
      ['a closed ![', [start, { type: 'data' }], 20, true],
      ['the longest label', [start], 10 + 1024, true],
      ['more text than a label holds', [start], 10 + 1025, false],
      ['an open ![', [{ type: 'labelImage', end: { offset: 10 } }], 20, false],
      ['no bracket', [{ type: 'data' }], 20, false],
      ['a closed [', [{ type: 'labelLink', _balanced: true, end: { offset: 10 } }], 20, false],
      ...['gfmFootnoteCall', 'labelLink', 'label', 'image', 'link'].map((type): [string, readonly Label[], number, boolean] => [`a ${type} since the ![`, [start, { type }], 20, false]),
    ])('at a ] after %s', (_name, tokens, offset, asked) => {
      expect(asks('gfmPotentialFootnoteCall', tokens, offset)).toBe(asked);
    });
  });

  it.each([['strikethrough'], [undefined]])('leaves a construct named %s alone', (name) => {
    expect(asks(name, [{ type: 'labelLink' }])).toBe(true);
  });

  it('keeps every construct of a character, and an extension without text constructs', () => {
    const [one, two]: [Construct, Construct] = [
      { name: 'one', tokenize: () => OK },
      { name: 'two', tokenize: () => OK },
    ];
    expect(linearBrackets({ disable: { null: ['x'] }, text: { 91: [one, two], 92: undefined } })).toEqual({ disable: { null: ['x'] }, text: { 91: [one, two], 92: [] } });
    const flow: Extension = { flow: { 91: one } };
    expect(linearBrackets(flow)).toBe(flow);
  });
});

describe('createNearest', () => {
  type Fake = { type: string; closed?: boolean };
  const contextOf = (tokens: Fake[]) => ({ events: tokens.map((token) => ['exit', token, undefined]) }) as unknown as TokenizeContext;
  const push = (context: TokenizeContext, token: Fake) => context.events.push(['exit', token as unknown as Token, undefined as never]);

  it('asks about each event once as the paragraph grows, not once per question', () => {
    const passes = vi.fn<(token: Token) => boolean>((token) => (token.type as string) === 'open');
    const nearest = createNearest(passes);
    const context = contextOf([{ type: 'open' }]);
    for (let index = 0; index < 1000; index = index + 1) {
      push(context, { type: 'word' });
      expect(nearest(context)?.type).toBe('open');
    }

    // One question per event, and one more per call to see that the hit still stands.
    expect(passes.mock.calls.length).toBeLessThanOrEqual(2001);
  });

  it('goes back to the one before when the nearest stops passing', () => {
    const nearest = createNearest((token) => (token as unknown as Fake).type === 'open' && (token as unknown as Fake).closed !== true);
    const [first, second]: [Fake, Fake] = [{ type: 'open' }, { type: 'open' }];
    const context = contextOf([first, second]);

    expect(nearest(context)).toBe(second);
    second.closed = true;
    expect(nearest(context)).toBe(first);
    first.closed = true;
    expect(nearest(context)).toBeUndefined();
  });

  it('reads the events again from a hit that a resolved link replaced', () => {
    const nearest = createNearest((token) => (token.type as string).startsWith('open'));
    const context = contextOf([{ type: 'open1' }, { type: 'word' }, { type: 'open2' }, { type: 'word' }]);
    expect(nearest(context)?.type).toBe('open2');

    context.events.splice(2, 2);
    push(context, { type: 'link' });
    push(context, { type: 'open3' });
    expect(nearest(context)?.type).toBe('open3');

    context.events.splice(2, 2);
    push(context, { type: 'link' });
    expect(nearest(context)?.type).toBe('open1');
  });

  it('goes on after the last hit when the parser took back events behind it', () => {
    const passes = vi.fn<(token: Token) => boolean>((token) => (token.type as string).startsWith('open'));
    const nearest = createNearest(passes);
    const context = contextOf([{ type: 'word' }, { type: 'open1' }, { type: 'word' }, { type: 'word' }]);
    nearest(context);
    context.events.splice(2, 2);
    push(context, { type: 'open2' });
    passes.mockClear();

    expect(nearest(context)?.type).toBe('open2');
    expect(passes.mock.calls.map(([token]) => token.type)).toEqual(['open2', 'open2']);
  });

  it('reads from the start when the parser took back events and nothing had passed', () => {
    const nearest = createNearest((token) => (token.type as string) === 'open');
    const context = contextOf([{ type: 'word' }, { type: 'word' }]);
    expect(nearest(context)).toBeUndefined();
    context.events.splice(0, 2);
    push(context, { type: 'open' });
    expect(nearest(context)?.type).toBe('open');
  });

  it('does not read what comes before a replaced hit again', () => {
    const passes = vi.fn<(token: Token) => boolean>((token) => (token.type as string).startsWith('open'));
    const nearest = createNearest(passes);
    const context = contextOf([{ type: 'open1' }, { type: 'word' }, { type: 'word' }, { type: 'open2' }]);
    nearest(context);
    context.events.splice(3, 1);
    push(context, { type: 'link' });
    passes.mockClear();

    expect(nearest(context)?.type).toBe('open1');
    expect(passes.mock.calls.map(([token]) => token.type)).toEqual(['link', 'open1']);
  });

  it('keeps each paragraph apart', () => {
    const nearest = createNearest((token) => (token.type as string) === 'open');
    expect(nearest(contextOf([{ type: 'open' }]))?.type).toBe('open');
    expect(nearest(contextOf([{ type: 'word' }]))).toBeUndefined();
    expect(nearest(contextOf([]))).toBeUndefined();
  });
});
