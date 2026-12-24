import type { Construct, Event, Extension, State, Token, TokenizeContext } from 'micromark-util-types';
import type { Root } from 'mdast';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { PluggableList, Processor } from 'unified';
import { describe, expect, it, vi } from 'vitest';
import { createNearest, linearBrackets, remarkLinearBrackets, tellsRewrite } from './linear-brackets';
import { remarkLinearConstructs } from './linear-constructs';

const parseWith = (plugins: PluggableList, markdown: string): Root => {
  let tree: Root = { type: 'root', children: [] };
  // The tree is taken as parsed; an empty one is rendered.
  const capture =
    () =>
    (root: Root): Root => {
      tree = structuredClone(root);
      return { type: 'root', children: [] };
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

/** Links with images, calls and marks inside, and bare URLs right behind. */
const LINKED = ['[', '[', '![', '![', ']', ']()', ']()', '](https://e.test)', '[x]', '[^a]', '![^a]', '**', '*a*', '~', '`c`', '<b>', 'http://e.test', 'www.e.test', 'me@e.test', 'a', ' '];

const mix = (seed: number, pieces: readonly string[] = PIECES): string => {
  const next = random(seed);
  const body = Array.from({ length: 1 + Math.floor(next() * 40) }, () => pieces[Math.floor(next() * pieces.length)] ?? '').join('');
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

  describe.each<[string, PluggableList]>([
    ['alone', [remarkGfm, remarkLinearBrackets]],
    ['before remarkLinearConstructs', [remarkGfm, remarkLinearBrackets, remarkLinearConstructs]],
  ])('behind links and images, %s', (_name, plugins) => {
    it.each([
      ['a URL behind a link with an image inside', '[>3![ A]()]()http://e'],
      ['a URL behind a link with an image and brackets inside', '[![しn[r]]()]()http://b'],
      ['a URL behind an image with brackets inside', '![***共_の*、*&_a**[[]2]()]()http://m'],
      ['a URL behind a link with an image and marks inside', '[~y~で~」~」![、*_は_*l]()]()http://s'],
      ['a footnote call far behind one with many marks inside', `![^${'*a'.repeat(12)}]${'b'.repeat(1100)}![^b] c\n\n[^${'*a'.repeat(12)}]: note\n\n[^b]: note`],
      ['a URL behind a link with calls, code and addresses inside', '[^a]**<b>~a@e.test`c`![[**http://b[^a]x1]()]()http://b \\*\\*_b_](b)![\n\n[^a]: note'],
    ])('keeps %s', (_text, markdown) => {
      expect(parseWith(plugins, markdown)).toEqual(parseWith([remarkGfm], markdown));
    });

    it.each(Array.from({ length: 5 }, (_, part) => part * 300))('reads the same document as remark-gfm alone (300 seeds after %i)', (before) => {
      for (let seed = before + 1; seed <= before + 300; seed = seed + 1) {
        const markdown = mix(seed, LINKED);
        expect(parseWith(plugins, markdown), `seed ${seed}: ${markdown}`).toEqual(parseWith([remarkGfm], markdown));
      }
    });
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
    const { find } = createNearest(passes);
    const context = contextOf([{ type: 'open' }]);
    for (let index = 0; index < 1000; index = index + 1) {
      push(context, { type: 'word' });
      expect(find(context)?.type).toBe('open');
    }

    // One question per event, and one more per call to see that the hit still stands.
    expect(passes.mock.calls.length).toBeLessThanOrEqual(2001);
  });

  it('goes back to the one before when the nearest stops passing', () => {
    const { find } = createNearest((token) => (token as unknown as Fake).type === 'open' && (token as unknown as Fake).closed !== true);
    const [first, second]: [Fake, Fake] = [{ type: 'open' }, { type: 'open' }];
    const context = contextOf([first, second]);

    expect(find(context)).toBe(second);
    second.closed = true;
    expect(find(context)).toBe(first);
    first.closed = true;
    expect(find(context)).toBeUndefined();
  });

  it('reads the events again from where a resolver wrote, and none before', () => {
    const passes = vi.fn<(token: Token) => boolean>((token) => (token.type as string).startsWith('open'));
    const { find, rewritten } = createNearest(passes);
    const context = contextOf([{ type: 'open1' }, { type: 'word' }, { type: 'open2' }, { type: 'open3' }, { type: 'word' }]);
    find(context);
    // The last event stays the last: nothing in the list itself tells that it was rewritten.
    context.events.splice(2, 2, ['enter', { type: 'link' } as never, undefined as never], ['exit', { type: 'link' } as never, undefined as never]);
    rewritten(context, 2);
    passes.mockClear();

    expect(find(context)?.type).toBe('open1');
    expect(passes.mock.calls.map(([token]) => token.type)).toEqual(['link', 'link', 'word', 'open1']);
  });

  it('keeps what it read where a resolver wrote only behind it', () => {
    const passes = vi.fn<(token: Token) => boolean>((token) => (token.type as string) === 'open');
    const { find, rewritten } = createNearest(passes);
    const context = contextOf([{ type: 'open' }, { type: 'word' }]);
    find(context);
    push(context, { type: 'link' });
    push(context, { type: 'link' });
    rewritten(context, 3);
    passes.mockClear();

    expect(find(context)?.type).toBe('open');
    expect(passes.mock.calls.map(([token]) => token.type)).toEqual(['link', 'link', 'open']);
  });

  it('takes a rewrite before the first question', () => {
    const { find, rewritten } = createNearest((token) => (token.type as string) === 'open');
    const context = contextOf([{ type: 'open' }]);
    rewritten(context, 0);
    expect(find(context)?.type).toBe('open');
  });

  it('reads text at the end again, which may be joined with more', () => {
    const passes = vi.fn<(token: Token) => boolean>(() => false);
    const { find } = createNearest(passes);
    const context = contextOf([{ type: 'word' }, { type: 'word' }, { type: 'data' }, { type: 'data' }]);
    find(context);
    passes.mockClear();
    find(context);
    expect(passes.mock.calls.map(([token]) => token.type)).toEqual(['data', 'data']);
  });

  it('keeps each paragraph apart', () => {
    const { find } = createNearest((token) => (token.type as string) === 'open');
    expect(find(contextOf([{ type: 'open' }]))?.type).toBe('open');
    expect(find(contextOf([{ type: 'word' }]))).toBeUndefined();
    expect(find(contextOf([]))).toBeUndefined();
  });
});

describe('tellsRewrite', () => {
  const event = (type: string, offset: number): Event => ['exit', { type, start: { offset } }, undefined] as unknown as Event;
  const context = {} as TokenizeContext;
  const resolve = (events: Event[]) => {
    const tell = vi.fn<(context: TokenizeContext, index: number) => void>();
    const { resolveTo } = tellsRewrite(tell)({ tokenize: (_effects, ok) => ok, resolveTo: () => events });
    expect(resolveTo?.([], context)).toBe(events);
    return tell.mock.calls;
  };

  it('tells of the first event that starts where the new one does, or with the `!` before it', () => {
    expect(resolve([event('a', 0), event('b', 3), event('data', 4), event('c', 5), event('d', 6), event('link', 5)])).toEqual([[context, 2]]);
  });

  it('tells of the whole list where nothing starts before', () => {
    expect(resolve([event('a', 0), event('link', 0)])).toEqual([[context, 0]]);
  });

  it('leaves the events of a construct that resolves nothing', () => {
    const events = [event('a', 0)];
    const { resolveTo } = tellsRewrite(() => undefined)({ tokenize: (_effects, ok) => ok });
    expect(resolveTo?.(events, context)).toBe(events);
  });
});
