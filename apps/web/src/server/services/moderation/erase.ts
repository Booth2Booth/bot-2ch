import type { StorageUnavailableError } from '@bot-2ch/domain/errors';
import type { EpochMillis } from '@bot-2ch/domain/model';
import { fx, TEXT_ERASURE_WAIT_MS, transition } from '@bot-2ch/domain/text-erasure';
import { okAsync } from 'neverthrow';
import type { ResultAsync } from 'neverthrow';
import type { ErasureRecord, TextErasureRepository } from '../../repositories/ports';

type Storage<T> = ResultAsync<T, StorageUnavailableError>;

/** What was deleted at this time or before has waited long enough. */
export const erasableSince = (now: EpochMillis): EpochMillis => now - TEXT_ERASURE_WAIT_MS;

/** One listed row (specs/text-erasure.qnt): the write asks again whether it is due, as it may have been put back. */
export const sweepText = (erasures: Pick<TextErasureRepository, 'erase'>, { target, state }: ErasureRecord, now: EpochMillis): Storage<void> =>
  fx(transition(state, { kind: 'sweep', now })).reduce<Storage<void>>((acc, effect) => {
    switch (effect.kind) {
      case 'eraseText':
        return acc.andThen(() => erasures.erase(target, erasableSince(now), now));
      default: {
        const _exhaustive: never = effect.kind;
        return _exhaustive;
      }
    }
  }, okAsync(undefined));
