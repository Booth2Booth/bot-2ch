import { describe, expect, it } from 'vitest';
import { searchInput } from '@bot-2ch/domain/read-params';
import { toSearchInput } from './input';

const inputOf = (args: object) => toSearchInput(searchInput.parse({ query: 'cat', ...args }));

describe('toSearchInput', () => {
  it('leaves out what the caller left out', () => {
    expect(inputOf({})).toEqual({ query: 'cat', sort: 'relevance' });
  });

  it.each([
    [{ has_url: true }, { kind: 'any' }],
    [{ has_url: false }, undefined],
    [{ url_domain: 'example.com' }, { kind: 'domain', domain: 'example.com' }],
    [
      { has_url: true, url_domain: 'example.com' },
      { kind: 'domain', domain: 'example.com' },
    ],
    [
      { has_url: false, url_domain: 'example.com' },
      { kind: 'domain', domain: 'example.com' },
    ],
  ])('turns %j into one URL filter', (args, url) => {
    expect(inputOf(args).url).toEqual(url);
  });
});
