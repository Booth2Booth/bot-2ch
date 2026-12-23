import { err, ok } from 'neverthrow';
import { describe, expect, it } from 'vitest';
import { checkCorrections } from './corrections';
import type { CorrectionTarget } from './corrections';
import { ValidationError } from './errors';
import type { PostNo, Trip } from './model';

const MINE = 'AbCdEfGhIj' as Trip;
const YOURS = 'KlMnOpQrSt' as Trip;
const no = (n: number) => n as PostNo;
const target = (n: number, trip: Trip | null = MINE, live = true): CorrectionTarget => ({ no: no(n), trip, live });
const refused = (...messages: readonly string[]) => err(new ValidationError(messages.map((message) => ({ path: 'corrects', message }))));

describe('checkCorrections', () => {
  it('lets an author correct its own live posts', () => {
    expect(checkCorrections(MINE, [no(1), no(3)], [target(3), target(1)])).toEqual(ok(undefined));
  });

  it('refuses an author without a trip: nothing proves the posts are its own', () => {
    expect(checkCorrections(null, [no(1)], [target(1, null)])).toEqual(refused('pass author as name#secret: only the trip that wrote a post can correct it'));
  });

  it('names every post it refuses, with the reason', () => {
    expect(checkCorrections(MINE, [no(1), no(2), no(3), no(4), no(5)], [target(1), target(2, YOURS), target(3, null), target(4, MINE, false)])).toEqual(
      refused('>>2 was not written with your trip', '>>3 was not written with your trip', '>>4 was deleted', '>>5 is not a post of this thread'),
    );
  });

  it('does not say whose a deleted post was', () => {
    expect(checkCorrections(MINE, [no(1)], [target(1, YOURS, false)])).toEqual(refused('>>1 was deleted'));
  });
});
