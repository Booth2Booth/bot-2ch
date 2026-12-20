import { describe, expect, it } from 'vitest';

import { findUIFences } from './fences';
import { summarizeUISource, summarizeUISpec, textCharsOf, toPlainText } from './plain-text';
import type { UISpec } from './ui-spec';

const stat = (label: string, value: number) => ({ type: 'Stat', props: { label, value } });
const fence = (spec: unknown): string => `\`\`\`ui\n${JSON.stringify(spec)}\n\`\`\``;
const statSpec = { root: 't', elements: { t: stat('A', 1) } };
const groupSpec = {
  root: 'g',
  elements: { g: { type: 'Group', props: { direction: 'row' }, children: ['a', 'b'] }, a: stat('A', 1), b: stat('B', 2) },
};
const BROKEN = '[ui: 表示できない spec]';

describe('summarizeUISource', () => {
  it('summarizes the JSON of a valid spec on one line', () => {
    expect(summarizeUISource(JSON.stringify(groupSpec))).toBe('Stat A: 1; Stat B: 2');
    expect(summarizeUISource(JSON.stringify({ root: 't', elements: { t: stat('A\n\n B', 1) } }))).toBe('Stat A B: 1');
  });

  it('names a source that does not pass the checks', () => {
    expect(summarizeUISource('{not json')).toBe('表示できない spec');
    expect(summarizeUISource('{"root":"a","elements":{"a":{"type":"Pie","props":{}}}}')).toBe('表示できない spec');
  });
});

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

describe('toPlainText on labels with line breaks', () => {
  it('keeps the replacement on one line so no fence is left', () => {
    const out = toPlainText(fence({ root: 't', elements: { t: stat('a\n```ui\n{}\n```', 1) } }));
    expect(out).toBe('[ui: Stat a ```ui {} ```: 1]');
    expect(findUIFences(out)).toHaveLength(0);
  });

  it('collapses CRLF, U+2028, U+2029 and tabs, and trims the ends', () => {
    const title = '\r\na\r\n\u2028b\u2029\tc\n';
    const out = toPlainText(fence({ root: 'l', elements: { l: { type: 'Line', props: { title, series: [{ name: 's', points: [{ t: '2026-12-20T00:00:00+09:00', v: 1 }] }] } } } }));
    expect(out).toMatch(/^\[ui: Line「 a b c 」1 系列/);
    expect(out).not.toMatch(/[\r\n\u2028\u2029\t]/);
  });

  it('trims a summary that ends in whitespace', () => {
    expect(toPlainText(fence({ root: 't', elements: { t: { type: 'Stat', props: { label: 'a', value: 1, unit: '\n' } } } }))).toBe('[ui: Stat a: 1]');
  });

  it('counts the collapsed text', () => {
    expect(textCharsOf(fence({ root: 't', elements: { t: stat('a\n\nb', 1) } }))).toBe(Array.from('[ui: Stat a b: 1]').length);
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

describe('Disclosure', () => {
  it('Disclosure のフェンスは ▸ 見出しと中身の要約の 1 行になる', () => {
    const spec = {
      root: 'd',
      elements: {
        d: { type: 'Disclosure', props: { summary: '今日のログ' }, children: ['t'] },
        t: { type: 'Text', props: { markdown: '- 9時 起床\n- 12時 昼食' } },
      },
    };
    expect(toPlainText(`前\n\n\`\`\`ui\n${JSON.stringify(spec)}\n\`\`\`\n\n後`)).toBe('前\n\n[ui: ▸ 今日のログ: - 9時 起床 - 12時 昼食]\n\n後');
  });
});
