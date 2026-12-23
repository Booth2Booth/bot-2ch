import { describe, expect, it } from 'vitest';

import { decodeKey, encodeKey } from './approve-key.ts';

describe('encodeKey', () => {
  it('leaves a plain key as it is', () => {
    expect(encodeKey('example.com/o/r_1.x~y-z')).toBe('example.com/o/r_1.x~y-z');
  });

  it.each([
    ['`$(id)`', '%60%24%28id%29%60'],
    [`"'!*;&|<>`, '%22%27%21%2A%3B%26%7C%3C%3E'],
    ['%PATH%', '%25PATH%25'],
    ['a b\n\\', 'a%20b%0A%5C'],
    ['日本', '%E6%97%A5%E6%9C%AC'],
  ])('writes %j in characters no shell reads, and back', (key, encoded) => {
    expect(encodeKey(key)).toBe(encoded);
    expect(decodeKey(encoded)).toBe(key);
  });

  it('writes half a surrogate pair as the replacement character', () => {
    expect(encodeKey('a\ud800b\ud800')).toBe('a%EF%BF%BDb%EF%BF%BD');
  });
});

describe('decodeKey', () => {
  it.each(['%', '%zz', '%ff', ''])('answers null for %j, which is no key', (text) => {
    expect(decodeKey(text)).toBeNull();
  });
});
