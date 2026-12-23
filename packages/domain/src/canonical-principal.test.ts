import { describe, expect, it } from 'vitest';
import { canonicalPrincipal } from './canonical-principal';

describe('canonicalPrincipal', () => {
  it.each([
    ['an email in one spelling', 'bot@example.com', 'bot@example.com'],
    ['an email in another case', 'Bot@Example.COM', 'bot@example.com'],
    ['an email with spaces around it', ' \tBot@example.com\n', 'bot@example.com'],
    ['a client ID, whose case is kept', 'Client-ID.access', 'Client-ID.access'],
    ['a client ID with spaces around it', ' Client-ID.access ', 'Client-ID.access'],
    ['a blank text', '  ', ''],
  ])('%s', (_name, raw, expected) => {
    expect(canonicalPrincipal(raw)).toBe(expected);
  });
});
