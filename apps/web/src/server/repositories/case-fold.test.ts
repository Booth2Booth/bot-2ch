import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { foldOf, foldPairsOf } from './case-fold';

const LAST_CODE_POINT = 0x10ffff;
const isSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdfff;

/** The characters SQLite's trigram tokenizer treats as one, by the form it stores: read from a real index. */
const tokenizerForms = (): ReadonlyMap<string, readonly string[]> => {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE VIRTUAL TABLE f USING fts5(t, tokenize = 'trigram'); CREATE VIRTUAL TABLE v USING fts5vocab(f, 'instance');");
  // Only letters with a case can fold, and three characters that stand for none are one to the tokenizer.
  const cased = Array.from({ length: LAST_CODE_POINT + 1 }, (_, code) => code)
    .filter((code) => code > 0 && !isSurrogate(code))
    .map((code) => String.fromCodePoint(code))
    .filter((char) => /[\p{L}\p{M}\p{N}\p{S}\ufffd-\uffff]/u.test(char) && !/[\p{Script=Han}\p{Script=Hangul}]/u.test(char));
  const insert = db.prepare('INSERT INTO f (t) VALUES (?)');
  db.exec('BEGIN');
  cased.forEach((char) => insert.run(`zz${char}`));
  db.exec('COMMIT');
  const rows = db.prepare('SELECT term, doc FROM v').all() as { term: string; doc: number }[];
  db.close();
  return rows.reduce((forms, { term, doc }) => {
    const stored = Array.from(term).at(-1) ?? '';
    return forms.set(stored, [...(forms.get(stored) ?? []), cased[doc - 1] ?? '']);
  }, new Map<string, readonly string[]>());
};

/** What SQL makes of a text: each pair replaced, then lower(), which knows ASCII only. */
const inSQL = (text: string, query: string): string =>
  foldPairsOf(query)
    .reduce((folded, { from, to }) => folded.replaceAll(from, to), text)
    .replaceAll(/[A-Z]/g, (char) => char.toLowerCase());

describe('foldOf / foldPairsOf', () => {
  it('match every form of a character that the trigram tokenizer matches', () => {
    const missed = [...tokenizerForms().values()]
      .filter((forms) => forms.length > 1)
      .flatMap((forms) => forms.flatMap((query) => forms.filter((written) => inSQL(written, query) !== foldOf(query)).map((written) => `${query} misses ${written}`)));

    expect(missed).toEqual([]);
  });

  it.each([
    ['ABC', 'abc'],
    ['CAFÉ', 'café'],
    ['ＡＰＩ', 'ａｐｉ'],
    ['ΣΑΣ ς', 'σασ σ'],
    ['Straße', 'straße'],
    ['İ', 'İ'],
    ['検索 😀 100%', '検索 😀 100%'],
  ])('folds %s to %s, one character for one', (text, folded) => {
    expect(foldOf(text)).toBe(folded);
  });

  it.each([
    ['検索の索引', []],
    ['API', []],
    ['task', ['\u017fs', '\u212ak']],
    ['Éé é', ['Éé']],
    ['ß', ['ẞß']],
  ])('replaces only what the query %s can meet: %j', (query, pairs) => {
    expect(foldPairsOf(query).map(({ from, to }) => from + to)).toEqual(pairs);
  });
});
