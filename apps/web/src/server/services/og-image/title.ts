import { covers, type FontSlice } from './slices';

/** The title as the card can draw it: what the font lacks would be an empty box, so it is left out. */
export const drawableTitle = (slices: readonly FontSlice[], title: string, fallback: string): string => {
  const covered = Array.from(title.normalize('NFC').replaceAll(/\s/g, ' '))
    .filter((char) => covers(slices, char))
    .join('');
  const drawable = covered.replaceAll(/ +/g, ' ').trim();
  return drawable === '' ? fallback : drawable;
};
