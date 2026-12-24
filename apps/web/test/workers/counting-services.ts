import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import type { EpochMillis } from '@bot-2ch/domain/model';
import { okAsync } from 'neverthrow';
import { createBoardActivityRepository } from '../../src/server/repositories/board-activity';
import { createBoardRepository } from '../../src/server/repositories/boards';
import { createCountRepository } from '../../src/server/repositories/counts';
import type { DB } from '../../src/server/repositories/d1';
import { createHotRepository } from '../../src/server/repositories/hot';
import { createLatestRepository } from '../../src/server/repositories/latest';
import { createMentionRepository } from '../../src/server/repositories/mentions';
import { createSharedAnswers } from '../../src/server/repositories/shared-answers';
import { createBoardService } from '../../src/server/services/board';
import { createSharedCounts } from '../../src/server/services/shared-counts';
import { createSocialService } from '../../src/server/services/social';
import { NOW } from './seed';

// One request to the services that count posts, over the real Cache API, with the rows it read.

/** Adds up `meta.rows_read` of the statements run through `all`, as the counting reads do. */
const meter = (db: DB) => {
  let rows = 0;
  const statement = (inner: D1PreparedStatement): D1PreparedStatement =>
    new Proxy(inner, {
      get: (target, key) => {
        if (key === 'bind') return (...args: unknown[]) => statement(target.bind(...args));
        if (key === 'all')
          return async () => {
            const result = await target.all();
            rows = rows + result.meta.rows_read;
            return result;
          };
        const value: unknown = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  const client = new Proxy(db.$client, { get: (target, key) => (key === 'prepare' ? (sql: string) => statement(target.prepare(sql)) : Reflect.get(target, key)) });
  return { db: new Proxy(db, { get: (target, key) => (key === '$client' ? client : Reflect.get(target, key)) }), rowsRead: () => rows };
};

const servicesOver = (db: DB, cacheName: string, at: EpochMillis, defer: (promise: Promise<unknown>) => void) => {
  const now = () => at;
  const boards = createBoardRepository(db);
  const counts = createSharedCounts({ counts: createCountRepository(db), answers: createSharedAnswers(async () => caches.open(cacheName)), now, defer });
  return {
    board: createBoardService({ boards, counts, guard: () => okAsync(undefined), now }),
    social: createSocialService({
      boards,
      mentions: createMentionRepository(db),
      latest: createLatestRepository(db),
      hot: createHotRepository(db),
      activity: createBoardActivityRepository(db),
      counts,
      now,
    }),
  };
};

export type CountingServices = ReturnType<typeof servicesOver>;

export type CountingRequest = { readonly db: DB; readonly cacheName: string; readonly at?: EpochMillis };

/** The next request over the same cache name sees what this one shared. */
export const request = async <T>({ db, cacheName, at = NOW }: CountingRequest, run: (services: CountingServices) => Promise<T>): Promise<{ readonly answer: T; readonly rowsRead: number }> => {
  const metered = meter(db);
  const ctx = createExecutionContext();
  const answer = await run(servicesOver(metered.db, cacheName, at, (promise) => ctx.waitUntil(promise)));
  await waitOnExecutionContext(ctx);
  return { answer, rowsRead: metered.rowsRead() };
};
