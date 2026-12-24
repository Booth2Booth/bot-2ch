/** A run in double quotes that ends where the word does, or a word. A quote anywhere else is a character like others. */
const PARTS = /"([^"]*)"(?=\s|$)|\S+/g;

/**
 * What a post must hold to match a trimmed query: each word, in any order, and each quoted run as one text. Quotes
 * around nothing ask for nothing; a query of only those is taken as it stands.
 */
export const queryWordsOf = (query: string): readonly string[] => {
  const parts = Array.from(query.matchAll(PARTS), ([word, run]) => run ?? word).filter((part) => part.trim() !== '');
  return parts.length === 0 ? [query] : [...new Set(parts)];
};
