import { describe, expect, it } from 'vitest';
import { parseSlices } from './slices';
import { drawableTitle } from './title';

const slices = parseSlices({ kana: 'U+3041-3096,U+30a1-30fa', latin: 'U+20-7e' });
const titleOf = (title: string): string => drawableTitle(slices, title, 'site');

describe('drawableTitle', () => {
  it.each([
    ['keeps a title the font covers', 'あいう abc', 'あいう abc'],
    ['drops an uncovered character and the gap it leaves', 'あ 🚀 い', 'あ い'],
    ['drops an uncovered character inside a word', 'あ🚀い', 'あい'],
    ['trims both ends', '🚀 あ 🎉', 'あ'],
    ['collapses any whitespace to one space', ' あ\u3000\n\t い ', 'あ い'],
    ['composes a decomposed character before looking it up', 'か\u3099', 'が'],
    ['falls back to the site name when nothing is left', '🚀 한국어', 'site'],
    ['falls back for an empty title', '', 'site'],
  ])('%s', (_name, title, expected) => {
    expect(titleOf(title)).toBe(expected);
  });
});
