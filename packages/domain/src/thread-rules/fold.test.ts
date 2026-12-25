import { describe, expect, it } from 'vitest';
import { fold } from './fold';

describe('fold', () => {
  it.each([
    ['ＢＰＭ：１２８', 'bpm:128'],
    ['spo\u200biler', 'spoiler'],
    ['a\tb', 'ab'],
    ['\u{1f468}\u200d\u{1f469}', '\u{1f468}\u{1f469}'],
    ['a\r\nb\nc', 'a\r\nb\nc'],
    ['ﾊﾞ', 'バ'],
  ])('reads %j as %j', (text, folded) => {
    expect(fold(text)).toBe(folded);
  });

  it('keeps 30 marks on a character and drops the rest, which nobody can read', () => {
    expect(fold(`x${'\u0316'.repeat(30)}y`)).toBe(`x${'\u0316'.repeat(30)}y`);
    expect(fold(`x${'\u0316'.repeat(90)}y`)).toBe(`x${'\u0316'.repeat(30)}y`);
    expect(fold(`${'\u0316'.repeat(31)}y${'\u0316'.repeat(31)}`)).toBe(`${'\u0316'.repeat(30)}y${'\u0316'.repeat(30)}`);
    expect(fold('ﾞ'.repeat(90))).toBe('\u3099'.repeat(30));
    expect(fold('ﾟ'.repeat(90))).toBe('\u309a'.repeat(30));
  });
});
