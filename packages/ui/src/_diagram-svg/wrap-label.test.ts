// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { labelWidth } from '../_chart-svg/label-width';
import { estimateWidth, LINE_HEIGHT, wrapLabel } from './wrap-label';

/** Each break may drop one space and nothing else. */
const leftover = (text: string, lines: readonly string[]): string =>
  lines.reduce((rest, line) => {
    const next = rest.startsWith(' ') ? rest.slice(1) : rest;
    expect(next.startsWith(line)).toBe(true);
    return next.slice(line.length);
  }, text);

const expectWraps = (text: string, maxWidth = 168): readonly string[] => {
  const { lines } = wrapLabel(text, maxWidth);
  for (const line of lines) expect(estimateWidth(line)).toBeLessThanOrEqual(maxWidth);
  expect(leftover(text, lines)).toBe('');
  return lines;
};

describe('estimateWidth', () => {
  // What Chromium draws with LINE Seed JP at 12px, for the characters wider than their cell count suggests.
  it.each([
    ['W', 13.85],
    ['@', 13.5],
    ['%', 12.11],
    ['#', 10.04],
    ['j', 4.29],
    [':', 4.14],
    ['|', 3.92],
    ['`', 6],
    ['§', 12],
    ['°', 12],
    ['±', 12],
    ['´', 12],
    ['×', 12],
    ['÷', 12],
    ['†', 12],
    ['′', 12],
    ['″', 12],
    ['‖', 12],
    ['€', 9.35],
    ['¥', 9.24],
    ['½', 12.11],
    ['★', 12.19],
    ['₩', 12.26],
    ['™', 12.59],
    ['—', 13],
    ['Æ', 13.06],
    ['⏎', 13.13],
    ['⁇', 13.35],
    ['⌫', 14.57],
    ['Ⅻ', 14.67],
    ['⬤', 14.83],
    ['Ⅷ', 18.01],
  ])('takes %s as at least %d wide', (character, drawn) => {
    expect(estimateWidth(character)).toBeGreaterThanOrEqual(drawn);
  });

  it.each(Array.from('0123456789,.−-+eKMBT'))('takes %s as at least as wide as a tick label draws it', (character) => {
    expect(estimateWidth(character)).toBeGreaterThanOrEqual(labelWidth(character));
  });

  it('takes a CJK glyph as exactly its 12px', () => {
    expect(estimateWidth('あ漢')).toBe(24);
  });

  it.each([
    ['a', 9],
    ['A', 10.5],
    ['i', 4.5],
    ['À', 12],
    ['👨‍👩‍👧', 15],
  ])('takes %s as %d wide', (character, width) => {
    expect(estimateWidth(character)).toBe(width);
  });
});

describe('wrapLabel', () => {
  it('keeps a short label on one line', () => {
    expect(wrapLabel('bot')).toEqual({ lines: ['bot'], width: estimateWidth('bot'), height: LINE_HEIGHT });
  });

  it('fits 40 CJK characters in 3 lines', () => {
    expect(expectWraps('あ'.repeat(40)).length).toBeLessThanOrEqual(3);
  });

  it('wraps 40 wide letters within the width', () => {
    expect(expectWraps('W'.repeat(40)).length).toBeGreaterThan(1);
  });

  it('measures the block by its widest line', () => {
    expect(wrapLabel('あ'.repeat(20))).toEqual({ lines: ['あ'.repeat(14), 'あ'.repeat(6)], width: 168, height: 2 * LINE_HEIGHT });
  });

  it('breaks English between words', () => {
    expect(expectWraps('the quick brown fox jumps over the lazy dog', 80)).toEqual(['the quick', 'brown fox', 'jumps', 'over the', 'lazy dog']);
  });

  it('breaks a word that is longer than a line, on a line of its own', () => {
    const lines = expectWraps(`a ${'b'.repeat(40)} c`);
    expect(lines).toEqual(['a', 'b'.repeat(18), 'b'.repeat(18), 'bbbb c']);
  });

  it('breaks between a CJK glyph and the Latin word next to it', () => {
    expect(expectWraps('あいうworkerえお', 60)).toEqual(['あいう', 'worker', 'えお']);
  });

  it('does not split an emoji sequence', () => {
    const family = '👨‍👩‍👧';
    expect(expectWraps(family.repeat(20), 40)).toEqual(Array.from({ length: 10 }, () => family.repeat(2)));
  });

  it('takes a character wider than the line as a line', () => {
    expect(wrapLabel('ああ', 5).lines).toEqual(['あ', 'あ']);
  });

  it('collapses runs of whitespace', () => {
    expect(wrapLabel('  a\n \tb  ').lines).toEqual(['a b']);
  });

  it.each(['', ' \n '])('gives one empty line for %j', (label) => {
    expect(wrapLabel(label)).toEqual({ lines: [''], width: 0, height: LINE_HEIGHT });
  });

  it.each([
    ['a full stop', 'ああああ。い', ['あああ', 'あ。い']],
    ['a comma', 'ああああ、い', ['あああ', 'あ、い']],
    ['two closing marks', 'ああああ」。', ['あああ', 'あ」。']],
    ['a closing bracket', 'ああああ）い', ['あああ', 'あ）い']],
    ['a long vowel mark', 'ああああー', ['あああ', 'あー']],
    ['a small kana', 'シシシシャシ', ['シシシ', 'シャシ']],
    ['a question mark after a space', 'ああああ ？', ['あああ', 'あ ？']],
    ['an ASCII bracket', 'ああああ)い', ['あああ', 'あ)い']],
  ])('does not begin a line with %s', (_name, text, lines) => {
    expect(expectWraps(text, 48)).toEqual(lines);
  });

  it.each([
    ['one', 'あああ「いう」', ['あああ', '「いう」']],
    ['two', 'ああ『「いう', ['ああ', '『「いう']],
    ['one before a space', 'あああ「 いう', ['あああ', '「 いう']],
  ])('does not end a line with an opening bracket: %s', (_name, text, lines) => {
    expect(expectWraps(text, 48)).toEqual(lines);
  });

  it.each(['‼️', '⁉️', '｣', '｡', '､', '〗', '〙', '｠'])('does not begin a line with %s', (mark) => {
    expect(expectWraps(`ああああ${mark}い`, 48)).toEqual(['あああ', `あ${mark}い`]);
  });

  it.each(['｢', '〖', '〘', '｟'])('does not end a line with %s', (mark) => {
    expect(expectWraps(`あああ${mark}いう`, 48)).toEqual(['あああ', `${mark}いう`]);
  });

  it('moves a whole word on with the mark that follows it', () => {
    expect(expectWraps('あい worker。', 88)).toEqual(['あい', 'worker。']);
  });

  it('does not begin a line with a mark inside a word that is cut', () => {
    expect(expectWraps(`${'b'.repeat(6)}。`, 54)).toEqual(['bbbbb', 'b。']);
  });

  it.each(['。', '「', 'ー', '「」'])('cuts a run of %s where the line is full, since there is no better place', (mark) => {
    const lines = expectWraps(mark.repeat(40));
    expect(lines.slice(0, -1).map((line) => estimateWidth(line))).toEqual(lines.slice(1).map(() => 168));
  });

  it('keeps every line within the width when a wide mark pulls a narrow letter along', () => {
    expect(expectWraps('iiW。W。', 28)).toEqual(['ii', 'W。', 'W。']);
  });

  it('measures each character once, however long the text', () => {
    const segment = vi.spyOn(Intl.Segmenter.prototype, 'segment');
    wrapLabel('あ'.repeat(120));
    const calls = segment.mock.calls.length;
    segment.mockRestore();
    expect(calls).toBeLessThanOrEqual(120 + 1);
  });
});
