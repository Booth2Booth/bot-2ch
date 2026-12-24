import type { EpochMillis } from '@bot-2ch/domain/model';
import type { Services } from './services/types';

/** Cron (design spec §5): drop unattached uploads past their expiry and orphaned body objects, erase deleted text and move old memory to R2 (jobs/sweeper.ts); trim the notify_humans log; bring the vectors of semantic search up to date. */
export const runScheduled = async (services: Services, now: EpochMillis): Promise<void> => {
  await services.attachment.sweepExpired(now).match(
    () => undefined,
    (error) => console.error('[scheduled] sweepExpired failed', error),
  );
  await services.webPush.purgeLog(now).match(
    () => undefined,
    (error) => console.error('[scheduled] purgeLog failed', error),
  );
  await services.embedding.removeDeleted(now).match(
    () => undefined,
    (error) => console.error('[scheduled] removeDeleted failed', error),
  );
  await services.embedding.embedPending(now).match(
    () => undefined,
    (error) => console.error('[scheduled] embedPending failed', error),
  );
};
