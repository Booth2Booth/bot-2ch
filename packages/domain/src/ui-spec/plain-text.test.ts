import { describe, expect, it } from 'vitest';

import { summarizeUISpec, textCharsOf, toPlainText } from './plain-text';
import type { UISpec } from './ui-spec';

const stat = (label: string, value: number) => ({ type: 'Stat', props: { label, value } });
const fence = (spec: unknown): string => `\`\`\`ui\n${JSON.stringify(spec)}\n\`\`\``;
const statSpec = { root: 't', elements: { t: stat('A', 1) } };
const groupSpec = {
  root: 'g',
  elements: { g: { type: 'Group', props: { direction: 'row' }, children: ['a', 'b'] }, a: stat('A', 1), b: stat('B', 2) },
};
const BROKEN = '[ui: 表示できない spec]';

describe('summarizeUISpec', () => {
  it('summarizes a single element with its kind', () => {
    expect(summarizeUISpec(statSpec)).toBe('Stat A: 1');
  });

  it('passes the children summaries in children order to the parent', () => {
    expect(summarizeUISpec(groupSpec)).toBe('Stat A: 1; Stat B: 2');
  });

  it('summarizes nested groups', () => {
    const spec: UISpec = {
      root: 'outer',
      elements: {
        outer: { type: 'Group', props: { direction: 'column' }, children: ['inner', 'c'] },
        inner: { type: 'Group', props: { direction: 'row' }, children: ['a'] },
        a: stat('A', 1),
        c: stat('C', 3),
      },
    };
    expect(summarizeUISpec(spec)).toBe('Stat A: 1; Stat C: 3');
  });

  it('returns an empty string for a missing root or an unknown type', () => {
    expect(summarizeUISpec({ root: 'x', elements: {} })).toBe('');
    expect(summarizeUISpec({ root: 'x', elements: { x: { type: 'Nope', props: {} } } })).toBe('');
    expect(summarizeUISpec({ root: 'constructor', elements: { constructor: { type: 'constructor', props: {} } } })).toBe('');
    expect(summarizeUISpec({ root: 'g', elements: { g: { type: 'Group', props: { direction: 'row' } } } })).toBe('');
  });
});

describe('toPlainText', () => {
  it('keeps a body without fences as it is', () => {
    const body = 'hello\n\n```ts\nconst a = 1;\n```\n\nbye\n';
    expect(toPlainText(body)).toBe(body);
  });

  it('replaces one fence with one line', () => {
    expect(toPlainText(fence(statSpec))).toBe('[ui: Stat A: 1]');
  });

  it('joins a Group of children with a semicolon', () => {
    expect(toPlainText(fence(groupSpec))).toBe('[ui: Stat A: 1; Stat B: 2]');
  });

  it('replaces two fences and keeps the text between them', () => {
    const body = `${fence(statSpec)}\n\nand\n\n${fence(groupSpec)}`;
    expect(toPlainText(body)).toBe('[ui: Stat A: 1]\n\nand\n\n[ui: Stat A: 1; Stat B: 2]');
  });

  it('keeps the text and the newlines around a fence byte for byte', () => {
    const body = `before\r\n${fence(statSpec)}\r\nafter\n`;
    expect(toPlainText(body)).toBe('before\r\n[ui: Stat A: 1]\r\nafter\n');
  });

  it('replaces a fence that does not parse', () => {
    expect(toPlainText('x\n```ui\n{oops\n```\ny')).toBe(`x\n${BROKEN}\ny`);
    expect(toPlainText(fence({ root: 'a', elements: { a: { type: 'Nope', props: {} } } }))).toBe(BROKEN);
  });

  it('replaces an unclosed fence through the end of the body', () => {
    expect(toPlainText(`a\n\`\`\`ui\n${JSON.stringify(statSpec)}`)).toBe('a\n[ui: Stat A: 1]');
  });

  it('slices by code points when an emoji comes before the fence', () => {
    expect(toPlainText(`😀😀\n${fence(statSpec)}\n😀`)).toBe('😀😀\n[ui: Stat A: 1]\n😀');
  });

  it('leaves a non-ui fence and a fence inside a list alone', () => {
    const body = `- item\n\n  ${'```ui'}\n  {}\n  ${'```'}\n`;
    expect(toPlainText(body)).toBe(body);
  });
});

describe('textCharsOf', () => {
  it('counts code points of the replaced text, emoji included', () => {
    expect(textCharsOf('😀a')).toBe(2);
    expect(textCharsOf(`😀\n${fence(statSpec)}`)).toBe(Array.from('😀\n[ui: Stat A: 1]').length);
  });

  it('counts a body without fences as it is', () => {
    expect(textCharsOf('')).toBe(0);
    expect(textCharsOf('abc')).toBe(3);
  });
});
