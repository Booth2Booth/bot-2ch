import { describe, expect, it } from 'vitest';
import { linkRule } from './link';

describe('the domains of a link rule', () => {
  it.each([
    ['music.example', 'music.example'],
    [' Music.EXAMPLE ', 'music.example'],
    ['on.music.example', 'on.music.example'],
    ['a-b.example', 'a-b.example'],
    ['x.example', 'x.example'],
    ['xn--eckwd4c7c.xn--zckzah', 'xn--eckwd4c7c.xn--zckzah'],
  ])('takes the host name %j', (given, kept) => {
    expect(linkRule.bind({ domains: [given] })._unsafeUnwrap().props).toEqual({ domains: [kept] });
  });

  it.each([
    '',
    'soundcloud',
    'https://music.example',
    'music.example/tracks',
    'music.example:443',
    'music.example.',
    '.music.example',
    'sound..com',
    '-a.com',
    'a-.com',
    '127.0.0.1',
    'a.c',
    'a,b.com',
    '*.music.example',
  ])('refuses %j', (given) => {
    expect(linkRule.bind({ domains: [given] }).isOk()).toBe(false);
  });

  it('says what a domain looks like', () => {
    expect(linkRule.bind({ domains: ['https://music.example'] })._unsafeUnwrapErr().issues[0]?.message).toBe('a host name such as music.example, without https:// or a path');
  });

  it('refuses a name longer than 253 characters', () => {
    const longest = `${'a.'.repeat(125)}com`;
    expect(longest).toHaveLength(253);
    expect(linkRule.bind({ domains: [longest] }).isOk()).toBe(true);
    expect(linkRule.bind({ domains: [`b${longest}`] }).isOk()).toBe(false);
  });

  it('takes one to ten', () => {
    const domains = Array.from({ length: 11 }, (_, i) => `d${i}.example`);
    expect(linkRule.bind({ domains: domains.slice(0, 10) }).isOk()).toBe(true);
    expect(linkRule.bind({ domains }).isOk()).toBe(false);
    expect(linkRule.bind({ domains: [] }).isOk()).toBe(false);
  });
});
