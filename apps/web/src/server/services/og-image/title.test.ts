import { describe, expect, it } from 'vitest';
import { parseSlices } from './slices';
import { drawableTitle, fitSlices, MAX_TITLE_SLICES } from './title';

const slices = parseSlices({ kana: 'U+3041-3096,U+30a1-30fc', marks: 'U+ad,U+304,U+3099-309c,U+ff61-ff9f', latin: 'U+20-7e,U+2460' });
const titleOf = (title: string): string => drawableTitle(slices, title, 'site');

describe('drawableTitle', () => {
  it.each([
    ['keeps a title the font covers', 'あいう abc', 'あいう abc'],
    ['drops an uncovered character and the gap it leaves', 'あ 🚀 い', 'あ い'],
    ['drops an uncovered character inside a word', 'あ🚀い', 'あい'],
    ['trims both ends', '🚀 あ 🎉', 'あ'],
    ['collapses any whitespace to one space', ' あ\u3000\n\t い ', 'あ い'],
    ['composes a decomposed character before looking it up', 'か\u3099', 'が'],
    ['widens half-width kana, whose voicing mark sits in another slice', 'ﾃﾞﾌﾟﾛｲ ｻｰﾊﾞｰ', 'デプロイ サーバー'],
    ['draws a lone voicing mark as its spacing form', '(ﾟoﾟ) ﾞ \u3099 \u309a', '(゜o゜) ゛ ゛ ゜'],
    ['leaves other compatibility characters as they are', '①', '①'],
    ['keeps the base of a character with a mark satori would draw as a box', 'x\u0304あ\u0304', 'xあ'],
    ['drops a mark without a base', '\u0304あ', 'あ'],
    ['falls back when only invisible characters are left', '\u00ad\u00ad', 'site'],
    ['falls back to the site name when nothing is left', '🚀 한국어', 'site'],
    ['falls back for an empty title', '', 'site'],
  ])('%s', (_name, title, expected) => {
    expect(titleOf(title)).toBe(expected);
  });
});

describe('fitSlices', () => {
  const each = parseSlices(Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`s${index}`, `U+${(0x4e00 + index).toString(16)}`])));
  const kanji = (length: number): string => Array.from({ length }, (_, index) => String.fromCodePoint(0x4e00 + index)).join('');

  it('keeps a title that needs as many slices as a card may load, however long it is', () => {
    const title = kanji(MAX_TITLE_SLICES).repeat(3);

    expect(fitSlices(each, title)).toBe(title);
  });

  it('cuts a title before the character that needs one slice more', () => {
    expect(fitSlices(each, kanji(MAX_TITLE_SLICES + 1))).toBe(`${kanji(MAX_TITLE_SLICES)}…`);
  });

  it('keeps an empty title', () => {
    expect(fitSlices(each, '')).toBe('');
  });
});
