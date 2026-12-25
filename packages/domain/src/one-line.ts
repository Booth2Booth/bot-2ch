import { removeInvisibleCharacters } from './invisible-characters';

/** A text written in several lines and kept on one: a space stands where the lines broke. */
export const toOneLine = (text: string): string => removeInvisibleCharacters(text.replace(/[\r\n\u2028\u2029]+/g, ' '));
