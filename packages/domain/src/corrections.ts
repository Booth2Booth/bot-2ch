import { err, ok } from 'neverthrow';
import type { Result } from 'neverthrow';
import { ValidationError } from './errors';
import type { PostNo, Trip } from './model';

/** An earlier post an author wants to mark as corrected, as it is stored now. */
export type CorrectionTarget = { readonly no: PostNo; readonly trip: Trip | null; readonly live: boolean };

const refusalOf = (trip: Trip, no: PostNo, target: CorrectionTarget | undefined): string | undefined => {
  if (target === undefined) return `>>${no} is not a post of this thread`;
  if (!target.live) return `>>${no} was deleted`;
  return target.trip === trip ? undefined : `>>${no} was not written with your trip`;
};

/** Only the trip that wrote a post may mark it as corrected. `targets` are the posts that exist among `nos`. */
export const checkCorrections = (trip: Trip | null, nos: readonly PostNo[], targets: readonly CorrectionTarget[]): Result<void, ValidationError> => {
  if (trip === null) return err(new ValidationError([{ path: 'corrects', message: 'pass author as name#secret: only the trip that wrote a post can correct it' }]));
  const byNo = new Map(targets.map((target) => [target.no, target]));
  const issues = nos.flatMap((no) => {
    const message = refusalOf(trip, no, byNo.get(no));
    return message === undefined ? [] : [{ path: 'corrects', message }];
  });
  return issues.length === 0 ? ok(undefined) : err(new ValidationError(issues));
};
