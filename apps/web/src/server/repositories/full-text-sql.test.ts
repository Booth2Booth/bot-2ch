import type { DatabaseSync } from 'node:sqlite';
import type { SearchSort } from '@bot-2ch/domain/read-params';
import type { BoardSlug, PostNo, ThreadID, Trip } from '@bot-2ch/domain/model';
import { queryWordsOf } from '@bot-2ch/domain/query-words';
import { beforeEach, describe, expect, it } from 'vitest';
import { foldOf } from './case-fold';
import { checkedWordsOf, checksOfOthers, holdsText, matchOf, phraseOf, trigramsOf } from './full-text-sql';
import { latestSQL } from './latest';
import type { LatestFilter, SearchFilter, SearchPageQuery } from './ports';
import { repliesSQL } from './replies-sql';
import { candidateStartSQL, fullTextSource, searchSQL } from './search-sql';
import { fragment } from './sql';
import { migratedSQLite, rowsOf, seedBoard, seedPost, seedThread } from './sqlite.fixture';

const THREAD = '01JFZ8Y3X5K7M9N0P1Q2R3S4TA' as ThreadID;
const OTHER = '01JFZ8Y3X5K7M9N0P1Q2R3S4TB' as ThreadID;
const TRIP = 'AbCdEfGh_-' as Trip;

const ALPHABET = Array.from('абвгдежзийклмнопрстуфхцчшщъыьэюя');
const GREEK = Array.from('αβγδεζηθικλμνξοπρστυφχψω');
const MANY_LETTERS = [...ALPHABET, ...GREEK].join('');

/** Texts that hold a query, hold its trigrams apart, or write it in another case. */
const TEXTS: readonly string[] = [
  'the station is far',
  'a stat, an action, a ratio: no such word',
  'STATION and Station',
  '検索の索引を作り直す',
  '検索の索 の索引 をばらばらに',
  'している。されている',
  'いる。している',
  'ＡＰＩ の説明',
  'ａｐｉ の説明',
  'CAFÉ au lait, café, Cafe',
  'ΟΔΟΣ οδος οδοσ',
  '\u212belvin \u212aelvin kelvin',
  'mi\u017f\u017fing missing',
  'say "hello" OR "bye" AND NOT x*',
  'hello OR bye',
  "it's 100% \\ under_score",
  '😀😃😄 faces 😀😃 😃😄',
  'aaaa aaab aaba',
  MANY_LETTERS,
  MANY_LETTERS.toUpperCase(),
  `${MANY_LETTERS.slice(0, 54)}!`,
  `far ${'x'.repeat(9000)} station`,
  `see https://bbs.example/news/${THREAD}#res-3`,
  `see https://bbs.example/news/${THREAD.toLowerCase()}#res-3`,
  `${THREAD}#res- and #res-3 apart`,
  `see https://bbs.example/news/${THREAD}#res-30`,
  'cat https://www.example.com/a',
  'cat https://example.org ample.com',
];

const QUERIES: readonly string[] = [
  'station', 'STATION', 'sta', '検索の索引', 'している', 'api', 'ＡＰＩ', 'ａｐｉ', 'café', 'CAFÉ', 'cafe', 'ΟΔΟΣ', 'οδος', 'Kelvin', '\u212aELVIN', '\u212belvin', 'missing', 'mi\u017fSING',
  'say "hello"', '"hello" OR', 'hello OR bye', 'x*', "it's", '100% \\', 'under_score', '😀😃😄', '😃😄 f', 'aaa', 'aaaa', 'aaab', 'aabaaa', MANY_LETTERS, MANY_LETTERS.toUpperCase(), 'xxx station', 'nothing here',
  `${'x'.repeat(190)} station`, 'example.com', '   ', 'a b',
].filter((query) => Array.from(query).length >= 3); // prettier-ignore

let db: DatabaseSync;

beforeEach(() => {
  db = migratedSQLite();
  seedBoard(db, { slug: 'news', createdAt: 0 });
  seedThread(db, { id: THREAD, board: 'news', createdAt: 0, lastPostedAt: 0 });
  seedThread(db, { id: OTHER, board: 'news', createdAt: 0, lastPostedAt: 0 });
  TEXTS.forEach((text, index) => seedPost(db, { thread: OTHER, no: index + 1, seq: index + 1, text, createdAt: index + 1, ...(index % 3 === 0 ? { trip: TRIP } : {}) }));
  // What a phrase finds in an index with positions: the answer every query below must give.
  db.exec("CREATE VIRTUAL TABLE reference USING fts5(text, tokenize = 'trigram'); INSERT INTO reference (rowid, text) SELECT seq, substr(body_inline, 1, 8192) FROM posts");
});

const phraseHits = (query: string): readonly number[] =>
  rowsOf<{ readonly seq: number }>(db, fragment('SELECT rowid AS seq FROM reference WHERE reference MATCH ? ORDER BY rowid DESC', phraseOf(query))).map(({ seq }) => seq);

const page = (sort: SearchSort) => ({ sort, limit: 100, window: 1000, checked: 2000 });
const search = (needle: string, sort: SearchSort = 'new', filter: SearchFilter = {}) =>
  rowsOf<{ readonly seq: number }>(db, searchSQL(fullTextSource({ words: [needle] }, filter), page(sort))).map(({ seq }) => seq);
const latestOf = (words: readonly string[]) => rowsOf<{ readonly seq: number }>(db, latestSQL({ text: { kind: 'fullText', words } }, undefined, 100, 2000)).map(({ seq }) => seq);

const latest = (needle: string) => latestOf([needle]);

/** A long body is indexed by its excerpt, which can hold a NUL; the tokenizer skips it. */
const seedExcerpt = (seq: number, excerpt: string): void => {
  seedPost(db, { thread: OTHER, no: seq, seq, text: excerpt, createdAt: seq });
  db.prepare("UPDATE posts SET body_inline = NULL, body_r2_key = 'k', excerpt = ? WHERE seq = ?").run(excerpt, seq);
  db.prepare('DELETE FROM posts_fts WHERE rowid = ?').run(seq);
  db.prepare('INSERT INTO posts_fts (rowid, text) VALUES (?, ?)').run(seq, excerpt);
};

describe('a full-text query', () => {
  it.each(QUERIES)('finds what the phrase %j finds', (query) => {
    const expected = phraseHits(query);

    expect(search(query)).toEqual(expected);
    expect(search(query, 'old')).toEqual(expected.toReversed());
    expect(search(query, 'relevance').toSorted((a, b) => b - a)).toEqual(expected);
    expect(latest(query)).toEqual(expected);
  });

  it('finds a word with a NUL inside', () => {
    seedExcerpt(100, 'a ter\0minal');

    expect(search('terminal')).toEqual([100]);
    expect(latest('terminal')).toEqual([100]);
  });

  it.each<[string, LatestFilter, number | undefined]>([
    ['no other filter', {}, undefined],
    ['a cursor', {}, 20],
    ['a board', { board: 'news' as BoardSlug }, 20],
    ['a trip', { trip: TRIP }, undefined],
    ['a trip and a cursor', { trip: TRIP }, 20],
  ])('reads the latest hits in the order of the index, a page at a time, with %s', (_filter, filter, before) => {
    const { sql, binds } = latestSQL({ ...filter, text: { kind: 'fullText', words: ['station'] } }, before, 1, 2000);
    const plan = rowsOf<{ readonly detail: string }>(db, fragment(`EXPLAIN QUERY PLAN ${sql}`, ...binds)).map(({ detail }) => detail);

    expect(plan.join('\n')).toMatch(filter.trip === undefined ? /SCAN posts_fts VIRTUAL TABLE INDEX/ : /SEARCH posts USING (COVERING )?INDEX posts_author_trip_idx/);
    expect(plan.join('\n')).not.toContain('TEMP B-TREE');
  });

  it('counts the posts of a URL check by hits, not by candidates', () => {
    const source = fullTextSource({ words: ['cat'] }, { url: { kind: 'domain', domain: 'example.com' } });

    expect(rowsOf(db, candidateStartSQL(source, 0))).toEqual([{ seq: 27, created_at: 27 }]);
    expect(rowsOf(db, candidateStartSQL(source, 1))).toEqual([]);
  });

  it('finds the links to a post, and none whose parts stand apart', () => {
    const replies = rowsOf<{ readonly seq: number; readonly exact: number }>(db, repliesSQL({ threadID: THREAD, no: 3 as PostNo, before: undefined, limit: 10 }));

    expect(replies.map(({ seq, exact }) => [seq, exact])).toEqual([
      [26, 0],
      [24, 0],
      [23, 1],
    ]);
  });
});

/** Words apart, in another order or case, too short for the index; a quoted run; a word no post holds. */
const WORD_QUERIES: readonly (readonly [query: string, seqs: readonly number[]])[] = [
  ['far station', [1]],
  ['far xxx', [22]],
  ['station  STATION\u3000far', [1]],
  ['索引 作り直す', [4]],
  ['作り直す 検索の', [4]],
  ['の 検索の索', [5, 4]],
  ['hello bye', [15, 14]],
  ['"hello OR" bye', [15]],
  ['bye "hello OR bye" x*', []],
  ['"hello" bye', [15, 14]],
  ['say "hello bye', [14]],
  ['lait CAFÉ', [10]],
  ['é cafe lait', [10]],
  ['É cafe', [10]],
  ['cat o', [28, 27]],
  ['cat zz', []],
  ['nothing station', []],
];

describe('a full-text query of several words', () => {
  it.each(WORD_QUERIES)('finds for %j the posts %j, which hold every word somewhere', (query, expected) => {
    const words = queryWordsOf(query);
    const holding = TEXTS.flatMap((text, index) => (words.every((word) => foldOf(text.slice(0, 8192)).includes(foldOf(word))) ? [index + 1] : [])).toReversed();
    const read = (sort: SearchSort) => rowsOf<{ readonly seq: number }>(db, searchSQL(fullTextSource({ words }, {}), page(sort))).map(({ seq }) => seq);

    expect(holding).toEqual(expected);
    expect(read('new')).toEqual(expected);
    expect(read('old')).toEqual(expected.toReversed());
    expect(read('relevance').toSorted((a, b) => b - a)).toEqual(expected);
    expect(latestOf(words)).toEqual(expected);
  });

  it.each(['new', 'old', 'relevance'] as const)('misses and repeats nothing by %s, whatever is written between its pages', (sort) => {
    const source = fullTextSource({ words: ['migration', 'v2', 'deploy'] }, {});
    const texts = ['deploy v2, then the migration', 'migration and deploy', 'V2 migration: deploy, deploy, deploy', 'v2 deploy'];
    const write = (from: number, to: number) => {
      for (let seq = from; seq <= to; seq += 1) seedPost(db, { thread: OTHER, no: seq, seq, text: `${texts[seq % 4]} ${seq}`, createdAt: seq });
    };
    type Row = { readonly seq: number; readonly score: number; readonly ceiling: number };
    const read = (last: Row | undefined): readonly number[] => {
      const after = sort === 'relevance' ? ({ kind: 'score', ...last } as SearchPageQuery['after']) : ({ kind: 'seq', ...last } as SearchPageQuery['after']);
      const rows = rowsOf<Row>(db, searchSQL(source, { ...page(sort), limit: 3, ...(last === undefined ? {} : { after }) }));
      const next = rows.at(-1);
      write(last === undefined ? 201 : 1000, last === undefined ? 220 : 0);
      return [...rows.map(({ seq }) => seq), ...(next === undefined ? [] : read(next))];
    };
    write(101, 140);

    const seqs = read(undefined);

    expect(new Set(seqs).size).toBe(seqs.length);
    expect(seqs.filter((seq) => seq <= 140).toSorted((a, b) => a - b)).toEqual(Array.from({ length: 40 }, (_, index) => index + 101).filter((seq) => seq % 2 === 0));
  });
});

describe('a full-text query among the posts of a trip or a thread', () => {
  const SHORTER = Array.from({ length: 12 }, (_, index) => `w${index + 10}`);
  const LONG_WORD = [...ALPHABET, ...GREEK].join('');
  /** What the index decides and the text alone does not: a NUL, a word past the 12, letters past the 50 replaced. */
  const ONLY_THE_INDEX_KNOWS: readonly (readonly [text: string, words: readonly string[]])[] = [
    ['a stat\0ion with a NUL', ['station', 'zz']],
    ['only sta\0 here', ['station']],
    [`${SHORTER.join(' ')} thirteen`, [...SHORTER, 'thirteen']],
    [`${SHORTER.join(' ')} thirt een`, [...SHORTER, 'thirteen']],
    [`${SHORTER.join(' ')} thirteen ÉCOLE xy`, [...SHORTER, 'école', 'thirteen', 'xy']],
    // The 13th short word is known neither to the index nor to the 12 checks: it asks for nothing.
    ['a1 a2 a3 a4 a5 a6 a7 a8 a9 b1 b2 b3 thirteen', [...'a1 a2 a3 a4 a5 a6 a7 a8 a9 b1 b2 b3 zz'.split(' '), 'thirteen']],
    [`${SHORTER.join(' ')} ${LONG_WORD}`, [...SHORTER, LONG_WORD]],
    [`${SHORTER.join(' ')} ${LONG_WORD.slice(0, 54)}`, [...SHORTER, LONG_WORD]],
    [`${LONG_WORD.slice(0, 54)}!`, [LONG_WORD]],
    [`${LONG_WORD}?`, [LONG_WORD]],
  ];
  const SCOPES: readonly (readonly [string, SearchFilter])[] = [
    ['trip', { trip: TRIP }],
    ['thread', { threadID: OTHER }],
  ];
  const URLS: readonly SearchFilter['url'][] = [undefined, { kind: 'any' }, { kind: 'domain', domain: 'example.com' }];

  beforeEach(() => {
    ONLY_THE_INDEX_KNOWS.forEach(([text], index) => seedExcerpt(101 + index, text));
    db.exec(`UPDATE posts SET author_trip = '${TRIP}'`);
  });

  it.each([...QUERIES.map((query) => [query]), ...WORD_QUERIES.map(([query]) => queryWordsOf(query)), ...ONLY_THE_INDEX_KNOWS.map(([, words]) => words), ['cat']])(
    'finds what it finds among them all: %s, %s',
    (...words) => {
      const read = (filter: SearchFilter, sort: SearchSort) => rowsOf<{ readonly seq: number }>(db, searchSQL(fullTextSource({ words }, filter), page(sort))).map(({ seq }) => seq);

      for (const url of URLS) for (const sort of ['new', 'old', 'relevance'] as const) for (const [, scope] of SCOPES) expect(read({ ...scope, url }, sort)).toEqual(read({ url }, sort));
      const ofTrip = latestSQL({ trip: TRIP, text: { kind: 'fullText', words } }, undefined, 100, 2000);
      expect(rowsOf<{ readonly seq: number }>(db, ofTrip).map(({ seq }) => seq)).toEqual(latestOf(words));
    },
  );

  it('adds a check of the rest only past 12 words, with no letters replaced but theirs', () => {
    const sqlOf = (words: readonly string[]) => checksOfOthers('t', { words, inURL: [] }).flatMap((check) => (check === undefined ? [] : [check.sql]));
    const letters = [...ALPHABET, ...Array.from('աբգդեզէըթժիլխծկհձղ')].join('');

    expect(sqlOf(SHORTER).join(' ')).not.toContain('json_each');
    expect(sqlOf([...SHORTER, 'banana', 'bonobo']).filter((sql) => sql.includes('json_each'))).toEqual([
      '(instr(t, char(0)) > 0 OR NOT EXISTS (SELECT 1 FROM json_each(?) WHERE instr(lower(t), value) = 0))',
    ]);
    expect(sqlOf([...SHORTER, letters.slice(0, 25), letters.slice(25)]).join(' ')).toContain('json_each');
    expect(sqlOf([...SHORTER, letters.slice(0, 25), `${letters.slice(25)}ո`]).join(' ')).not.toContain('json_each');
  });

  it('reads the words past the 12 in the text as well', () => {
    db.exec("INSERT INTO posts_fts (posts_fts) VALUES ('delete-all')");
    const read = (words: readonly string[]) => rowsOf<{ readonly seq: number }>(db, searchSQL(fullTextSource({ words }, { trip: TRIP }), page('new'))).map(({ seq }) => seq);

    expect(read([...SHORTER, 'thirteen'])).toEqual([105, 103]);
    expect(read([...SHORTER, 'école', 'thirteen', 'xy'])).toEqual([105]);
  });

  it.each(SCOPES)('asks the index about no post whose text tells: %s', (_name, scope) => {
    // FTS5 starts the whole expression anew for each post it is asked about, which rows_read does not show.
    db.exec("INSERT INTO posts_fts (posts_fts) VALUES ('delete-all')");

    expect(search('station')).toEqual([]);
    expect(search('station', 'new', scope)).toEqual([3, 1]);
    expect(search('sta', 'relevance', scope).toSorted((a, b) => b - a)).toEqual([3, 2, 1]);
  });
});

describe('the queries above', () => {
  it('find something, nothing, and candidates that are no hit', () => {
    const candidates = (query: string) => rowsOf(db, fragment('SELECT rowid FROM posts_fts WHERE posts_fts MATCH ?', trigramsOf(query))).length;

    expect(QUERIES.filter((query) => phraseHits(query).length > 0).length).toBeGreaterThan(25);
    expect(candidates('station')).toBe(phraseHits('station').length + 1);
    expect(candidates('している')).toBeGreaterThan(0);
  });
});

describe('trigramsOf', () => {
  it.each([
    ['ab', '"ab"'],
    ['abc', '"abc"'],
    ['abcd', '"abc" AND "bcd"'],
    ['aaaaa', '"aaa"'],
    ['a"b c', '"a""b" AND """b " AND "b c"'],
    ['😀😃😄x', '"😀😃😄" AND "😃😄x"'],
  ])('asks for each three characters of %s once: %s', (query, expected) => {
    expect(trigramsOf(query)).toBe(expected);
  });
});

describe('matchOf', () => {
  it('asks for the trigrams of the words that have any', () => {
    expect(matchOf(['abcd', 'xy', 'def'])).toBe('"abc" AND "bcd" AND "def"');
    expect(matchOf(['😀😃'])).toBe('"😀😃"');
  });
});

describe('checkedWordsOf', () => {
  const words = Array.from({ length: 12 }, (_, index) => 'x'.repeat(20 - index));

  it('takes 12 words, the short ones first', () => {
    expect(checkedWordsOf(words)).toEqual(words.toReversed());
    expect(checkedWordsOf([...words, 'ab'])).toEqual(['ab', ...words.toReversed().slice(0, 11)]);
  });

  it('counts characters, not UTF-16 units, so a short word of emoji keeps its place', () => {
    expect(checkedWordsOf(['abc', '😀😃'])).toEqual(['😀😃', 'abc']);
  });

  it('leaves the words past them to their trigrams, so a hit stays one', () => {
    const many = ['the', 'station', 'is', 'far', 't', 'h', 'e', 's', 'a', 'i', 'o', 'n', 'f', 'r'];

    expect(rowsOf<{ readonly seq: number }>(db, searchSQL(fullTextSource({ words: many }, {}), page('new'))).map(({ seq }) => seq)).toEqual([1]);
  });
});

describe('holdsText', () => {
  it.each(['abc', '検索の', '😀😃😄'])('checks nothing for %s: one trigram is the whole query', (query) => {
    expect(holdsText('t', query)).toBeUndefined();
  });

  it('replaces the other forms of the letters of the query', () => {
    expect(holdsText('t', '検索の索')).toEqual(fragment('(instr(lower(t), ?) > 0 OR instr(t, char(0)) > 0)', '検索の索'));
    expect(holdsText('t', 'ÉÉÈé')).toEqual(fragment("(instr(lower(replace(replace(t, 'É', 'é'), 'È', 'è')), ?) > 0 OR instr(t, char(0)) > 0)", 'ééèé'));
  });

  it.each(['', 'ո'])('checks a query with 50 letters to replace whole, and leaves out the next: %j', (next) => {
    const letters = [...ALPHABET, ...Array.from('աբգդեզէըթժիլխծկհձղ')].join('');
    const { sql = '', binds = [] } = holdsText('t', letters + next) ?? {};

    expect(sql.split('replace(').length - 1).toBe(50);
    expect(binds).toEqual([letters]);
  });

  it('checks only the start of a query with more letters than D1 nests calls for', () => {
    const { sql = '', binds = [] } = holdsText('t', MANY_LETTERS) ?? {};

    expect(sql.split('replace(').length - 1).toBeLessThanOrEqual(50);
    expect(sql.split('replace(').length - 1).toBeGreaterThan(45);
    expect(MANY_LETTERS.startsWith(String(binds[0]))).toBe(true);
  });
});
