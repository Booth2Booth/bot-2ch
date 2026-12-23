import { cpuTime, LINEAR_MS } from '@bot-2ch/domain/cpu-time.fixture';
import type { Root } from 'mdast';
import { describe, expect, it } from 'vitest';
import { MAX_MENTION_LINKS, remarkMentions, splitMentions, tripPagePath } from './mention-link';

const T1 = 'AbCdEfGhIj';

describe('splitMentions', () => {
  it.each<{ name: string; text: string; expected: unknown }>([
    { name: 'plain text', text: 'hello', expected: [{ kind: 'text', text: 'hello' }] },
    { name: 'empty', text: '', expected: [] },
    {
      name: 'a mention between text',
      text: `hi @◆${T1} there`,
      expected: [
        { kind: 'text', text: 'hi ' },
        { kind: 'mention', trip: T1, raw: `@◆${T1}` },
        { kind: 'text', text: ' there' },
      ],
    },
    {
      name: 'two mentions, full-width ＠ first',
      text: `＠◆${T1}@◆KlMnOpQrSt`,
      expected: [
        { kind: 'mention', trip: T1, raw: `＠◆${T1}` },
        { kind: 'mention', trip: 'KlMnOpQrSt', raw: '@◆KlMnOpQrSt' },
      ],
    },
    { name: 'an 11th character', text: `@◆${T1}k`, expected: [{ kind: 'text', text: `@◆${T1}k` }] },
  ])('$name', ({ text, expected }) => {
    expect(splitMentions(text)).toEqual(expected);
  });

  it('keeps the mentions past the limit as text', () => {
    expect(splitMentions(`@◆${T1} @◆${T1} end`, 1)).toEqual([
      { kind: 'mention', trip: T1, raw: `@◆${T1}` },
      { kind: 'text', text: ` @◆${T1} end` },
    ]);
  });

  it('takes time linear in the number of mentions', () => {
    const text = `@◆${T1} `.repeat(65_536);
    expect(cpuTime(() => splitMentions(text))).toBeLessThan(LINEAR_MS);
  });
});

describe('tripPagePath', () => {
  it('links to the trip page', () => {
    expect(tripPagePath(T1)).toBe(`/trips/${T1}`);
  });
});

describe('remarkMentions', () => {
  const run = (tree: Root): Root => remarkMentions()(tree);

  it('turns a mention in text into an anchor with data-mention-trip, keeping the text around it', () => {
    const tree: Root = { type: 'root', children: [{ type: 'paragraph', children: [{ type: 'text', value: `yo @◆${T1}!` }] }] };

    expect(run(tree)).toEqual({
      type: 'root',
      children: [
        {
          type: 'paragraph',
          children: [
            { type: 'text', value: 'yo ' },
            { type: 'text', value: `@◆${T1}`, data: { hName: 'a', hProperties: { href: `/trips/${T1}`, dataMentionTrip: T1 } } },
            { type: 'text', value: '!' },
          ],
        },
      ],
    });
  });

  it('leaves links, code and already-anchored text alone', () => {
    const anchored = { type: 'text' as const, value: `@◆${T1}`, data: { hName: 'a', hProperties: { href: '#res-1' } } };
    const tree: Root = {
      type: 'root',
      children: [
        { type: 'paragraph', children: [{ type: 'link', url: 'https://example.com', children: [{ type: 'text', value: `@◆${T1}` }] }, { type: 'inlineCode', value: `@◆${T1}` }, anchored] },
        { type: 'code', value: `@◆${T1}` },
        { type: 'paragraph', children: [{ type: 'linkReference', identifier: 'x', referenceType: 'full', children: [{ type: 'text', value: `@◆${T1}` }] }] },
      ],
    };

    expect(run(structuredClone(tree))).toEqual(tree);
  });

  it('links the first MAX_MENTION_LINKS mentions of a post, counted over all its text', () => {
    const paragraph = (value: string) => ({ type: 'paragraph' as const, children: [{ type: 'text' as const, value }] });
    const linked = { type: 'text', value: `@◆${T1}`, data: { hName: 'a', hProperties: { href: `/trips/${T1}`, dataMentionTrip: T1 } } };
    const tree = (): Root => ({
      type: 'root',
      children: [paragraph(`@◆${T1} `.repeat(MAX_MENTION_LINKS - 1)), { type: 'blockquote', children: [paragraph(`@◆${T1} @◆${T1}`)] }, paragraph(`@◆${T1}`)],
    });
    const plugin = remarkMentions();
    const [, quote, last] = plugin(tree()).children;

    expect(MAX_MENTION_LINKS).toBe(256);
    expect(quote).toEqual({ type: 'blockquote', children: [{ type: 'paragraph', children: [linked, { type: 'text', value: ` @◆${T1}` }] }] });
    expect(last).toEqual(paragraph(`@◆${T1}`));
    expect(plugin(tree()).children[1]).toEqual(quote);
  });

  it('counts the mentions, not the text around them', () => {
    const paragraph = (value: string) => ({ type: 'paragraph' as const, children: [{ type: 'text' as const, value }] });
    const [, last] = run({ type: 'root', children: [paragraph(`a @◆${T1} b`), paragraph(`@◆${T1}`.repeat(MAX_MENTION_LINKS))] }).children;
    expect(last).toMatchObject({ children: { length: MAX_MENTION_LINKS, [MAX_MENTION_LINKS - 1]: { type: 'text', value: `@◆${T1}` } } });
    expect(last).not.toHaveProperty(['children', MAX_MENTION_LINKS - 1, 'data']);
    expect(last).toHaveProperty(['children', MAX_MENTION_LINKS - 2, 'data']);
  });
});
