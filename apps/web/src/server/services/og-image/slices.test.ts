import { describe, expect, it } from 'vitest';
import { covers, parseRanges, parseSlices, pickSlices } from './slices';

const slices = parseSlices({ kanji: 'U+25ee8,U+4e00-4e02', kana: 'U+3041-3096', latin: 'U+20-7e,U+3041' });
const idsFor = (text: string): readonly string[] => pickSlices(slices, text).map((slice) => slice.id);

describe('parseRanges', () => {
  it('reads single code points and ranges, inclusive, in either case', () => {
    expect(parseRanges('U+25ee8,U+3041-3096,U+00FF')).toEqual([
      [0x25ee8, 0x25ee8],
      [0x3041, 0x3096],
      [0xff, 0xff],
    ]);
  });

  it('reads an empty list as no range', () => {
    expect(parseRanges('')).toEqual([]);
  });
});

describe('covers', () => {
  it.each([
    ['一', true],
    ['丂', true],
    ['七', false],
    ['\u3040', false],
    ['ぁ', true],
    ['ゖ', true],
    ['\u3097', false],
    ['\u{25ee8}', true],
    ['\u{25ee9}', false],
    ['🚀', false],
  ])('%s: %s', (char, expected) => {
    expect(covers(slices, char)).toBe(expected);
  });
});

describe('pickSlices', () => {
  it('picks the slices a text needs once each, in the table order', () => {
    expect(idsFor('abあい一a')).toEqual(['kanji', 'kana', 'latin']);
  });

  it('takes the first slice of a character two of them cover', () => {
    expect(idsFor('ぁ')).toEqual(['kana']);
  });

  it('finds an astral code point, and skips what nothing covers', () => {
    expect(idsFor('\u{25ee8}🚀')).toEqual(['kanji']);
    expect(idsFor('🚀')).toEqual([]);
    expect(idsFor('')).toEqual([]);
  });
});
