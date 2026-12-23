import { describe, expect, it } from 'vitest';
import { logText } from './log-text';

describe('logText: a request value as one short piece of a log line', () => {
  it.each([
    ['a C0 control', '\u0000'],
    ['a line feed', '\n'],
    ['a carriage return', '\r'],
    ['an escape', '\u001b'],
    ['DEL', '\u007f'],
    ['a C1 next line', '\u0085'],
    ['a line separator', '\u2028'],
    ['a paragraph separator', '\u2029'],
    ['a bidi override', '\u202e'],
    ['a bidi isolate', '\u2066'],
    ['an Arabic letter mark', '\u061c'],
    ['a zero-width space', '\u200b'],
    ['a word joiner', '\u2060'],
    ['a byte order mark', '\ufeff'],
    ['a soft hyphen', '\u00ad'],
    ['a Hangul filler', '\u3164'],
    ['a tag character', '\u{e0041}'],
    ['a lone surrogate', '\ud800'],
  ])('drops %s', (_name, char) => {
    expect(logText(`a${char}${char}b`, 10)).toBe('ab');
  });

  it('keeps ordinary text', () => {
    expect(logText('名無し bot/1.0 😀', 64)).toBe('名無し bot/1.0 😀');
  });

  it.each([
    ['abc', 'abc'],
    ['abcd', 'abc…'],
    ['😀😀😀', '😀😀😀'],
    ['😀😀😀😀', '😀😀😀…'],
    ['a\nb\nc\n', 'abc'],
  ])('cuts %j to three characters, never inside one', (text, expected) => {
    expect(logText(text, 3)).toBe(expected);
  });
});
