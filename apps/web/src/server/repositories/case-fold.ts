export type FoldPair = { readonly from: string; readonly to: string };

/** Greek capitals with an iota (ᾈ of ᾀ), which toUpperCase() writes as two letters: the small ones by code, and how far. */
const GREEK_WITH_IOTA: readonly (readonly [first: number, count: number, capital: number])[] = [
  [0x1f80, 8, 8],
  [0x1f90, 8, 8],
  [0x1fa0, 8, 8],
  [0x1fb3, 1, 9],
  [0x1fc3, 1, 9],
  [0x1ff3, 1, 9],
];

/**
 * Forms the trigram tokenizer takes for the first letter of each entry, which toUpperCase() does not lead to. By code
 * where an editor could normalize them: the Kelvin, Ångström, Ohm and micro signs, and two iotas.
 */
const OTHER_FORMS: readonly string[] = [
  's\u017f',
  'k\u212a',
  '\u00e5\u212b',
  '\u03c9\u2126',
  '\u03bc\u00b5',
  '\u03b9\u0345\u1fbe',
  '\u1e61\u1e9b',
  'ßẞ',
  'ǆǅ',
  'ǉǈ',
  'ǌǋ',
  'ǳǲ',
  'βϐ',
  'εϵ',
  'θϑϴ',
  'κϰ',
  'πϖ',
  'ρϱ',
  'σς',
  'φϕ',
  '\ufffd\ufffe\uffff',
  ...GREEK_WITH_IOTA.flatMap(([first, count, capital]) => Array.from({ length: count }, (_, index) => String.fromCodePoint(first + index, first + index + capital))),
];

const FORMS_OF = new Map(OTHER_FORMS.map(([letter = '', ...forms]) => [letter, forms]));
const LETTER_OF = new Map(OTHER_FORMS.flatMap(([letter = '', ...forms]) => forms.map((form) => [form, letter] as const)));

const isOneCharacter = (text: string): boolean => Array.from(text).length === 1;

const foldCharacter = (char: string): string => {
  const lower = char.toLowerCase();
  return LETTER_OF.get(char) ?? (isOneCharacter(lower) ? lower : char);
};

/** The text as the trigram index stores it: case folded, one character for one. SQL's lower() folds ASCII only. */
export const foldOf = (text: string): string => Array.from(text, foldCharacter).join('');

const isASCII = (char: string): boolean => char < '\u0080';

/** The other forms of a folded letter; the ASCII one is left to lower(). */
const formsOf = (letter: string): readonly string[] =>
  [letter.toUpperCase(), ...(FORMS_OF.get(letter) ?? [])].filter((form) => form !== letter && !isASCII(form) && isOneCharacter(form) && foldCharacter(form) === letter);

/** What to replace in a text, before lower(), so that it holds foldOf(query) wherever the index matches the query. */
export const foldPairsOf = (query: string): readonly FoldPair[] => [...new Set(foldOf(query))].flatMap((letter) => formsOf(letter).map((from) => ({ from, to: letter })));
