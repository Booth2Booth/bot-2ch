// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { cellsOf, truncateLabel } from './truncate';

describe('truncateLabel', () => {
  it('keeps a label that fits', () => {
    expect(truncateLabel('abcde', 6)).toBe('abcde');
    expect(truncateLabel('日本語', 6)).toBe('日本語');
  });

  it('cuts the end of a long Latin label', () => {
    expect(truncateLabel('abcdefghij', 6)).toBe('abc…');
  });

  it('counts CJK as two cells and keeps the start', () => {
    expect(truncateLabel('日本語のとても長いラベルです', 8)).toBe('日本語…');
  });

  it('counts wide Latin letters as more than one cell', () => {
    expect(truncateLabel('Agent memory', 14)).toBe('Agent mem…');
    expect(truncateLabel('MMMMMMMMMMMMMM', 14).endsWith('…')).toBe(true);
  });

  it('counts narrow Latin letters as less than one cell', () => {
    expect(truncateLabel('illlllllllllllllll', 14)).toBe('illlllllllllllllll');
    expect(truncateLabel('I'.repeat(28), 14)).toBe('I'.repeat(28));
  });

  it('does not split a surrogate pair', () => {
    expect(truncateLabel('a𠮷𠮷𠮷', 6)).toBe('a𠮷…');
  });

  it.each([
    ['a family', '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}\u200d\u{1f466}'],
    ['a flag', '\u{1f1ef}\u{1f1f5}'],
    ['a skin tone', '\u{1f44d}\u{1f3fd}'],
  ])('keeps %s whole, or cuts before it', (_name, emoji) => {
    expect(truncateLabel(`ab${emoji}cdefgh`, 7)).toBe(`ab${emoji}…`);
    expect(truncateLabel(`ab${emoji}cdefgh`, 6)).toBe('ab…');
  });

  it('keeps a combining mark with its letter', () => {
    const ga = '\u304b\u3099';
    expect(truncateLabel(ga.repeat(5), 8)).toBe(`${ga.repeat(3)}…`);
  });
});

describe('cellsOf', () => {
  it.each([
    ['small ASCII letters and punctuation', 'az+#-', 1.2],
    ['every digit', '0123456789', 1.2],
    ['ASCII capitals', 'ABCDEFGHJKLNOPQRSTUVXYZ', 1.4],
    ['wide ASCII', 'mwMW@%', 1.8],
    ['narrow ASCII', "iljI.,:;'!|` ", 0.5],
    ['the emoji selector', '\ufe0f', 0.5],
    ['the ampersand', '&', 1.5],
    ['accented capitals', 'ÀÓŽ', 1.6],
    ['Greek and Cyrillic capitals', 'ΑΩАЯ', 1.6],
    ['accented small letters', 'éüñß', 1.2],
    ['Greek and Cyrillic small letters', 'ͱαπӏԯ', 1.4],
    ['wide non-ASCII small letters', 'ŵφωжмфшщыюљњ', 1.8],
    ['wide capitals', 'ÆŴẀẂẄΜΦΨЉЊЖМФШЩЫЮ', 2.1],
    ['wide punctuation and symbols of Latin-1', '—―‥…※‼⁇⁈⁉©®¼½¾æœ₩™', 2],
    ['symbols', '←→⇒−∑√≤≥①⑳─■●▲◆★☆♪✓', 2],
    ['the first and last symbols', '\u2190\u2bff', 2],
    ['letterlike and number forms', '\u2100℃№Ⅳ\u218fŒ', 2.4],
    ['long arrows', '\u27f0⟶⟹\u27ff', 2.4],
    ['emoji', '😀🚀🎉👍✨⭐✅❤☀✔ℹ↩↪⌚〰〽㊗㊙', 2.5],
    ['the widest symbols', 'Ⅷ‰‱', 2.8],
    ['CJK', 'あ漢ｱＡ\u2e80𠮷', 2],
  ])('counts %s', (_name, characters, cells) => {
    for (const character of characters) expect([character, cellsOf(character)]).toEqual([character, cells]);
  });

  it.each([
    ['a family of four', '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}\u200d\u{1f466}', 2.5],
    ['a flag', '\u{1f1ef}\u{1f1f5}', 2.5],
    ['a thumb with a skin tone', '\u{1f44d}\u{1f3fd}', 2.5],
    ['a heart with the emoji selector', '\u2764\ufe0f', 2.5],
    ['a copyright sign shown as emoji', '\u00a9\ufe0f', 2.5],
    ['a keycap digit', '1\ufe0f\u20e3', 2.5],
    ['a keycap number sign', '#\ufe0f\u20e3', 2.5],
    ['a keycap asterisk without the selector', '*\u20e3', 2.5],
    ['a digit with the selector alone', '1\ufe0f', 1.2],
    ['か with a combining voiced mark', '\u304b\u3099', 2],
    ['e with a combining accent', 'e\u0301', 1.2],
    ['half-width ｶ with its voiced mark, which takes its own room', '\uff76\uff9e', 4],
  ])('counts %s as one', (_name, cluster, cells) => {
    expect(cellsOf(cluster)).toBe(cells);
  });

  it.each(['★★★★★', '⭐⭐⭐⭐', '❤️❤️❤️'])('keeps %s whole in the 10 cells of a heatmap row name', (name) => {
    expect(truncateLabel(name, 10)).toBe(name);
  });

  it.each([
    ['below the symbols', '\u20ff', 1.2],
    ['between Latin and Greek', '\u036f', 1.2],
    ['after Cyrillic', '\u0530', 1.2],
    ['between the symbols and CJK', '\u2c30', 1.2],
    ['before the long arrows', '\u27ef', 2],
    ['after the long arrows', '\u2800', 2],
    ['after the number forms', '\u2190', 2],
  ])('counts a character %s', (_name, character, cells) => {
    expect(cellsOf(character)).toBe(cells);
  });
});
