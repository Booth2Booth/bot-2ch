import { describe, expect, it } from 'vitest';

import { calloutKind } from './callout';

describe('Callout', () => {
  it.each([
    ['info', '情報'],
    ['ok', '完了'],
    ['danger', '注意'],
  ] as const)('says the tone %s as %s in the summary', (tone, word) => {
    expect(calloutKind.summarize({ tone, text: '本文' }, [])).toBe(`Callout ${word}: 本文`);
  });

  it('quotes the title in the summary', () => {
    expect(calloutKind.summarize({ tone: 'info', title: '見出し', text: '本文' }, [])).toBe('Callout 情報「見出し」: 本文');
  });

  it('shortens a long text to 200 characters in the summary', () => {
    expect(calloutKind.summarize({ tone: 'info', text: 'あ'.repeat(201) }, [])).toBe(`Callout 情報: ${'あ'.repeat(200)}…`);
  });

  it.each(['info', 'ok', 'danger'])('takes the tone %s', (tone) => {
    expect(calloutKind.props.safeParse({ tone, text: 'a' }).success).toBe(true);
  });

  it('takes a title of 80 and a text of 1000 characters', () => {
    expect(calloutKind.props.safeParse({ tone: 'ok', title: 'x'.repeat(80), text: 'x'.repeat(1000) }).success).toBe(true);
  });

  it.each([
    ['no tone', { text: 'a' }],
    ['an unknown tone', { tone: 'warning', text: 'a' }],
    ['an empty title', { tone: 'ok', title: '', text: 'a' }],
    ['a title of 81 characters', { tone: 'ok', title: 'x'.repeat(81), text: 'a' }],
    ['an empty text', { tone: 'ok', text: '' }],
    ['a text of 1001 characters', { tone: 'ok', text: 'x'.repeat(1001) }],
  ])('refuses %s', (_name, value) => {
    expect(calloutKind.props.safeParse(value).success).toBe(false);
  });
});
