import { describe, expect, it } from 'vitest';

import { checkoutOfBody, formatCheckout, isOtherLiveBranch, isVisible, parseCheckout, type Checkout, type View } from './checkout.ts';

const SHA = '197a41e';

describe('formatCheckout', () => {
  it('writes the branch and the sha around an @', () => {
    expect(formatCheckout({ branch: 'main', sha: SHA })).toBe('main@197a41e');
  });

  // No branch, so no @ before the sha: `@197a41e` read as an empty branch name on the board.
  it('writes only the sha on a detached HEAD', () => {
    expect(formatCheckout({ branch: null, sha: SHA })).toBe('197a41e');
  });
});

describe('parseCheckout', () => {
  it.each<[string, Checkout]>([
    ['main@197a41e', { branch: 'main', sha: SHA }],
    ['@197a41e', { branch: null, sha: SHA }],
    ['197a41e', { branch: null, sha: SHA }],
    ['feat/memory-branch-recall@197a41e', { branch: 'feat/memory-branch-recall', sha: SHA }],
    ['user@host@197a41e', { branch: 'user@host', sha: SHA }],
    ['main@0123456789abcdef0123456789abcdef01234567', { branch: 'main', sha: '0123456789abcdef0123456789abcdef01234567' }],
  ])('reads %s', (segment, checkout) => {
    expect(parseCheckout(segment)).toEqual(checkout);
  });

  it.each<Checkout>([
    { branch: 'a@b/c', sha: 'abcdef0' },
    { branch: null, sha: 'abcdef0' },
  ])('reads back what formatCheckout wrote for $branch', (checkout) => {
    expect(parseCheckout(formatCheckout(checkout))).toEqual(checkout);
  });

  it.each([
    ['no @', 'claude-opus-5-5'],
    ['a bare word that is no sha', 'trunk'],
    ['a bare sha of 6 characters', '197a41'],
    ['a sha of 6 characters', 'main@197a41'],
    ['a sha of 41 characters', `main@${'a'.repeat(41)}`],
    ['an upper-case sha', 'main@197A41E'],
    ['a sha with a trailing word', 'main@197a41e x'],
    ['a sha with a leading word', 'main@x197a41e'],
    ['nothing after the @', 'main@'],
    ['an empty segment', ''],
  ])('has no checkout for %s', (_name, segment) => {
    expect(parseCheckout(segment)).toBeNull();
  });
});

describe('checkoutOfBody', () => {
  const body = (footer: string): string => `**依頼**: 直す\n\n**結果**: 直しました\n\n${footer}`;

  it('reads the last segment of the footer', () => {
    expect(checkoutOfBody(body('<sub>session 318015d6 · claude-code · claude-opus-5-5 · main@197a41e</sub>'))).toEqual({ branch: 'main', sha: SHA });
  });

  it('reads a detached footer without the @', () => {
    expect(checkoutOfBody(body('<sub>session 318015d6 · codex · unknown · 197a41e</sub>'))).toEqual({ branch: null, sha: SHA });
  });

  it('reads a detached footer an earlier version wrote with the @', () => {
    expect(checkoutOfBody(body('<sub>session 318015d6 · codex · unknown · @197a41e</sub>'))).toEqual({ branch: null, sha: SHA });
  });

  it('reads a footer whose lines end in CRLF', () => {
    expect(checkoutOfBody('**依頼**: x\r\n\r\n<sub>session 1 · codex · m · main@197a41e</sub>\r\n')).toEqual({ branch: 'main', sha: SHA });
  });

  it('reads the last footer line when an earlier line looks like one', () => {
    const forged = '<sub>session 1 · codex · m · other@abcdef0</sub>';
    expect(checkoutOfBody(`${forged}\n\n<sub>session 2 · codex · m · main@197a41e</sub>`)).toEqual({ branch: 'main', sha: SHA });
  });

  it.each([
    ['a footer from before checkouts', '<sub>session 318015d6 · claude-code · claude-opus-5-5</sub>'],
    ['an old footer whose model holds an @ and a hex tail', '<sub>session 318015d6 · claude-code · claude-3-5-sonnet@20240620</sub>'],
    ['a footer with a broken checkout', '<sub>session 1 · codex · m · main@nothex!</sub>'],
    ['a footer line with text after it', '<sub>session 1 · codex · m · main@197a41e</sub> trailing'],
    ['a footer line with text before it', 'x <sub>session 1 · codex · m · main@197a41e</sub>'],
    ['no footer', '**依頼**: 直す'],
  ])('has no checkout for %s', (_name, footer) => {
    expect(checkoutOfBody(body(footer))).toBeNull();
  });
});

describe('isOtherLiveBranch', () => {
  const live = new Set(['main', 'feat/a']);

  it('is another branch that still exists here', () => {
    expect(isOtherLiveBranch({ branch: 'feat/a', sha: SHA }, 'main', live)).toBe(true);
  });

  it.each<[string, Checkout]>([
    ['the current branch', { branch: 'main', sha: SHA }],
    ['a branch that is gone', { branch: 'feat/gone', sha: SHA }],
    ['a detached checkout', { branch: null, sha: SHA }],
  ])('is not %s', (_name, checkout) => {
    expect(isOtherLiveBranch(checkout, 'main', live)).toBe(false);
  });
});

describe('isVisible', () => {
  const ANCESTOR = 'aaaaaaa';
  const scoped: View = { kind: 'scoped', current: 'main', live: new Set(['main', 'feat/a']), isAncestor: (sha) => sha === ANCESTOR };

  it('shows a post without a checkout', () => {
    expect(isVisible(null, scoped)).toBe(true);
  });

  it('shows a post of the current branch, even one HEAD has not reached', () => {
    expect(isVisible({ branch: 'main', sha: 'bbbbbbb' }, scoped)).toBe(true);
  });

  it('shows a post of a branch that is no longer here, such as one deleted after its merge', () => {
    expect(isVisible({ branch: 'feat/merged', sha: 'bbbbbbb' }, scoped)).toBe(true);
  });

  it('shows a post written on a detached HEAD', () => {
    expect(isVisible({ branch: null, sha: 'bbbbbbb' }, scoped)).toBe(true);
  });

  it('shows a post of another live branch whose sha HEAD already contains', () => {
    expect(isVisible({ branch: 'feat/a', sha: ANCESTOR }, scoped)).toBe(true);
  });

  it('hides a post of another live branch that HEAD has not merged', () => {
    expect(isVisible({ branch: 'feat/a', sha: 'bbbbbbb' }, scoped)).toBe(false);
  });

  // claude-mem#7409: a squash or rebase merge leaves no ancestor, so the post shows only once the branch is deleted.
  it('hides a squash-merged branch while it is still here, and shows it once it is deleted', () => {
    const squashed: Checkout = { branch: 'feat/squashed', sha: 'ccccccc' };
    expect(isVisible(squashed, { ...scoped, live: new Set(['main', 'feat/squashed']) })).toBe(false);
    expect(isVisible(squashed, { ...scoped, live: new Set(['main']) })).toBe(true);
  });

  it('shows everything when the view is not scoped', () => {
    expect(isVisible({ branch: 'feat/a', sha: 'bbbbbbb' }, { kind: 'all' })).toBe(true);
  });
});
