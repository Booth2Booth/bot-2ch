import { describe, expect, it } from 'vitest';
import { queryWordsOf } from './query-words';

describe('queryWordsOf', () => {
  it.each<[name: string, query: string, words: readonly string[]]>([
    ['one word', 'station', ['station']],
    ['spaces of any width and number', 'migration  デプロイ\u3000本番\t39\nx', ['migration', 'デプロイ', '本番', '39', 'x']],
    ['a word given twice', 'cat dog cat', ['cat', 'dog']],
    ['the case as written', 'Cat cat', ['Cat', 'cat']],
    ['a quoted run with its spaces', 'cat "hello  big world" dog', ['cat', 'hello  big world', 'dog']],
    ['a full-width space in a quoted run', '"検索\u3000索引"', ['検索\u3000索引']],
    ['a quoted word', '"cat" dog', ['cat', 'dog']],
    ['two quoted runs', '"a b" "c d"', ['a b', 'c d']],
    ['a quote that is never closed', 'say "hello world', ['say', '"hello', 'world']],
    ['a quote that is never opened', 'hello world" now', ['hello', 'world"', 'now']],
    ['the quote left over after a run', '"a b" c"', ['a b', 'c"']],
    ['quotes inside a word', '{"key":"value"} x"y"z', ['{"key":"value"}', 'x"y"z']],
    ['a quoted start of a longer word', '"type":"posted"', ['"type":"posted"']],
    ['an empty run beside a word', 'cat "" "  "', ['cat']],
    ['a lone quote', '"', ['"']],
    ['quotes only', '""', ['""']],
    ['blank runs only', '"" "  "', ['"" "  "']],
  ])('reads %s', (_name, query, words) => {
    expect(queryWordsOf(query)).toEqual(words);
  });
});
