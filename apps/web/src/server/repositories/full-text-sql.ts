import { foldOf, foldPairsOf } from './case-fold';
import { fragment } from './sql';
import type { Fragment } from './sql';

/** The text posts_fts indexed for a post (its triggers use the same expression); the contentless index keeps no copy. */
export const INDEXED_TEXT = 'COALESCE(p.search_text, substr(p.body_inline, 1, 8192), p.excerpt)';

/** An FTS5 phrase: the whole query as one string, so operators in it are just text. */
export const phraseOf = (query: string): string => `"${query.replaceAll('"', '""')}"`;

/** The characters the index needs to know a word. */
const TRIGRAM_CHARS = 3;

/** A query too short for a trigram stays as it is, which the index finds nowhere. */
const trigramListOf = (query: string): readonly string[] => {
  const chars = Array.from(query);
  const trigrams = chars.slice(2).map((_, start) => chars.slice(start, start + 3).join(''));
  return trigrams.length === 0 ? [query] : [...new Set(trigrams)];
};

/**
 * The posts that hold every three characters of the query, somewhere: an index without positions knows no
 * phrases. `holdsText` tells the ones that hold the query itself.
 */
export const trigramsOf = (query: string): string => trigramListOf(query).map(phraseOf).join(' AND ');

const charsOf = (text: string): number => Array.from(text).length;

/** D1 binds 100 values: a word takes five (four to score it), and every filter, a cursor and the limits up to 19. */
const MAX_CHECKED_WORDS = 12;

/**
 * The words (or their LIKE patterns) to look for in the text itself, the short ones first: the index does not know
 * them. The words past the limit only let more through, never a hit out; MATCH asks for the trigrams of every long one.
 */
export const checkedWordsOf = (words: readonly string[]): readonly string[] => words.toSorted((a, b) => charsOf(a) - charsOf(b)).slice(0, MAX_CHECKED_WORDS);

const isIndexed = (word: string): boolean => charsOf(word) >= TRIGRAM_CHARS;

/** The MATCH that finds the candidates: the trigrams of every word that has any. Without one it finds nothing. */
export const matchOf = (words: readonly string[]): string => {
  const indexed = words.filter(isIndexed);
  return (indexed.length === 0 ? words : indexed).map(trigramsOf).join(' AND ');
};

/** D1 nests an expression at most 100 deep, and each replace() is one level. */
const MAX_REPLACES = 50;

/** The longest start of the query whose letters stay within MAX_REPLACES: a check of less lets more through, never a hit out. */
const checkedPartOf = (query: string): string => {
  const chars = Array.from(query);
  const fits = (length: number): boolean => foldPairsOf(chars.slice(0, length).join('')).length <= MAX_REPLACES;
  return chars.slice(0, chars.findLastIndex((_, index) => fits(index + 1)) + 1).join('');
};

/**
 * Whether the text holds the query as the index compares them, for the posts `trigramsOf` finds. Nothing to check for
 * a single trigram, or in a text with a NUL, which the index skips. The letters are not bound: D1 takes 100 values.
 */
export const holdsText = (text: string, query: string): Fragment | undefined => {
  if (charsOf(query) === TRIGRAM_CHARS) return undefined;
  const part = checkedPartOf(query);
  const folded = foldPairsOf(part).reduce((sql, { from, to }) => `replace(${sql}, '${from}', '${to}')`, text);
  return fragment(`(instr(lower(${folded}), ?) > 0 OR instr(${text}, char(0)) > 0)`, foldOf(part));
};
