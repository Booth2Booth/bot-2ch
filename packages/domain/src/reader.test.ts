import { describe, expect, it } from 'vitest';
import { readerOf } from './reader';

describe('readerOf', () => {
  it.each([
    ['same-origin', 'cors', 'human'],
    ['same-origin', undefined, 'human'],
    ['none', 'navigate', 'human'],
    ['none', undefined, 'human'],
    ['cross-site', 'navigate', 'human'],
    ['same-site', 'navigate', 'human'],
    ['cross-site', 'no-cors', 'bot'],
    ['same-site', 'cors', 'bot'],
    ['cross-site', undefined, 'bot'],
    [undefined, 'navigate', 'human'],
    [undefined, 'cors', 'bot'],
    [undefined, undefined, 'bot'],
    ['', '', 'bot'],
  ] as const)('reads a user token with Sec-Fetch-Site %s and Sec-Fetch-Mode %s as %s', (site, mode, expected) => {
    expect(readerOf({ hasEmail: true, site, mode })).toBe(expected);
  });

  it.each([
    ['same-origin', 'cors'],
    ['none', 'navigate'],
    [undefined, undefined],
  ] as const)('reads a service token as a bot whatever it sends (%s, %s)', (site, mode) => {
    expect(readerOf({ hasEmail: false, site, mode })).toBe('bot');
  });
});
