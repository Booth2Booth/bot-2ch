import { covers, type FontSlice, sliceOf } from './slices';

/** Fonts one title may load. Ordinary titles need under 20; satori keeps the last 8 cards' fonts in a 128 MB isolate. */
export const MAX_TITLE_SLICES = 32;

const HALF_WIDTH_KANA = /[\uff61-\uff9f]+/g;
const INVISIBLE_OR_MARK = /[\p{C}\p{M}]/u;

const graphemes = new Intl.Segmenter('ja', { granularity: 'grapheme' });

/** One code point per kana: `ﾃﾞ` as `デ`, and a voicing mark with nothing to join as its spacing form. */
const composeKana = (title: string): string =>
  title
    .replaceAll(HALF_WIDTH_KANA, (run) => run.normalize('NFKC'))
    .normalize('NFC')
    .replaceAll('\u3099', '\u309b')
    .replaceAll('\u309a', '\u309c');

/** satori draws a grapheme with one font, so a mark from another slice would box it: only the base is kept. */
const baseCharacters = (title: string): readonly string[] => Array.from(graphemes.segment(title), ({ segment }) => String.fromCodePoint(segment.codePointAt(0) ?? 0));

/** The title as the card can draw it: what the font lacks would be an empty box, so it is left out. */
export const drawableTitle = (slices: readonly FontSlice[], title: string, fallback: string): string => {
  const covered = baseCharacters(composeKana(title).replaceAll(/\s+/g, ' '))
    .filter((char) => covers(slices, char) && !INVISIBLE_OR_MARK.test(char))
    .join('');
  const drawable = covered.replaceAll(/ +/g, ' ').trim();
  return drawable === '' ? fallback : drawable;
};

/** Cuts a drawable title before the first character that needs one font more than a card may load. */
export const fitSlices = (slices: readonly FontSlice[], title: string): string => {
  const chars = Array.from(title, (char) => ({ char, slice: sliceOf(slices, char) }));
  const loadable = new Set([...new Set(chars.map(({ slice }) => slice))].slice(0, MAX_TITLE_SLICES));
  const end = chars.findIndex(({ slice }) => !loadable.has(slice));
  if (end === -1) return title;
  return `${chars
    .slice(0, end)
    .map(({ char }) => char)
    .join('')}…`;
};
