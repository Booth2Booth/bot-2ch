import { describe, expect, it } from 'vitest';
import { linksToOneOf } from './link-hosts';

const DOMAINS = ['music.example', 'open.spotify.com'];

describe('linksToOneOf', () => {
  it.each([
    'https://music.example/artist/track',
    'http://music.example/a',
    'HTTPS://Music.example/a',
    'いい曲 https://music.example、おすすめ',
    '「https://music.example」',
    'https://music.example、@◆abcdefghij さん',
    'https://music.example。@◆abcdefghij',
    '<a href="https://music.example">',
    '**https://music.example**',
    '_https://music.example_',
    'https://music.example...',
    'https://my_name.music.example/a',
    'https://on.music.example/abc',
    'https://music.example',
    'https://music.example:443/a',
    'https://music.example./a',
    'https://music.example?a=1',
    'https://music.example#a',
    'https://user@music.example/a',
    '[track](https://music.example/a) is good',
    '<https://music.example>',
    '[track](https://music.example)',
    'これ https://music.example/a/bいい曲',
    'https://example.com/ and https://open.spotify.com/track/1',
  ])('lets %j through', (markdown) => {
    expect(linksToOneOf(DOMAINS, markdown)).toBe(true);
  });

  it.each([
    '',
    'no link here',
    '>>12 I agree',
    'https://music:1.example/a',
    'https://music.example%2eevil.example/a',
    'https://evil.example,.music.example',
    'https://evil.example=.music.example/a',
    'music.example/artist',
    'ftp://music.example/a',
    'https://notmusic.example/a',
    'https://music.example.evil.example/a',
    'https://music.example@evil.example/',
    'https://music.example:pass@evil.example/',
    'https://evil.example/https/music.example',
    'https://evil.example\\@music.example/',
    'https://spotify.com/track/1',
    'https://musicXexample/a',
  ])('refuses %j', (markdown) => {
    expect(linksToOneOf(DOMAINS, markdown)).toBe(false);
  });

  it('reads no more of a link than the longest host name, so a body of dashes takes no time', () => {
    const longest = `${'a'.repeat(239)}.music.example`;
    expect(longest).toHaveLength(253);
    expect(linksToOneOf(DOMAINS, `https://${longest}/a`)).toBe(true);
    expect(linksToOneOf(DOMAINS, `https://a${longest}/a`)).toBe(false);
    expect(linksToOneOf(DOMAINS, `https://${longest}.evil.example/a`)).toBe(false);
  });
});
