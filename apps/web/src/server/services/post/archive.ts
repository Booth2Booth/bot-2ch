import { BODY_ARCHIVE_WAIT_MS, fx, transition } from '@bot-2ch/domain/body-archive';
import type { BodyArchive, BodyArchiveEffect, BodyArchiveEvent } from '@bot-2ch/domain/body-archive';
import type { StorageUnavailableError } from '@bot-2ch/domain/errors';
import type { EpochMillis } from '@bot-2ch/domain/model';
import { okAsync } from 'neverthrow';
import type { ResultAsync } from 'neverthrow';
import type { ArchivableBody, BodyArchiveRepository, BodyStore } from '../../repositories/ports';
import { bodyKey } from './content';

export type ArchiveDeps = { readonly bodies: Pick<BodyStore, 'put'>; readonly archive: BodyArchiveRepository; readonly newID: () => string };

type Storage<T> = ResultAsync<T, StorageUnavailableError>;

/** A post written at this time or before has kept its text in D1 long enough. */
export const archivableSince = (now: EpochMillis): EpochMillis => now - BODY_ARCHIVE_WAIT_MS;

const perform = ({ bodies, archive, newID }: ArchiveDeps, { seq, text }: ArchivableBody, effect: BodyArchiveEffect): Storage<BodyArchiveEvent> => {
  switch (effect.kind) {
    case 'putBody': {
      const key = bodyKey(newID());
      return bodies.put(key, text).map((): BodyArchiveEvent => ({ kind: 'stored', key }));
    }
    case 'switchBody':
      return archive.switchBody({ seq, text, key: effect.key }).map((written): BodyArchiveEvent => {
        if (!written) console.error('[archive] the post changed since it was listed, and stays in D1', seq, effect.key);
        return { kind: 'switched' };
      });
    default: {
      const _exhaustive: never = effect;
      return _exhaustive;
    }
  }
};

/** Drives one listed body to its end (specs/body-archive.qnt). */
export const archiveBody = (deps: ArchiveDeps, body: ArchivableBody, now: EpochMillis): Storage<void> => {
  const run = (state: BodyArchive): Storage<void> =>
    fx(state).reduce<Storage<void>>((acc, effect) => acc.andThen(() => perform(deps, body, effect)).andThen((event) => run(transition(state, event))), okAsync(undefined));
  return run(transition(body.state, { kind: 'sweep', now }));
};
