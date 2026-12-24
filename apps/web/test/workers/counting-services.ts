import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import type { EpochMillis } from '@bot-2ch/domain/model';
import { okAsync } from 'neverthrow';
import { createBoardActivityRepository } from '../../src/server/repositories/board-activity';
import { createBoardRepository } from '../../src/server/repositories/boards';
import { createCountRepository } from '../../src/server/repositories/counts';
import { createDB } from '../../src/server/repositories/d1';
import type { DB } from '../../src/server/repositories/d1';
import { createHotRepository } from '../../src/server/repositories/hot';
import { createLatestRepository } from '../../src/server/repositories/latest';
import { createMentionRepository } from '../../src/server/repositories/mentions';
import { createSearchRepository } from '../../src/server/repositories/search';
import { createSharedAnswers } from '../../src/server/repositories/shared-answers';
import { createBoardService } from '../../src/server/services/board';
import { createSearchService } from '../../src/server/services/search';
import { createSharedCounts } from '../../src/server/services/shared-counts';
import { createSocialService } from '../../src/server/services/social';
import { NOW } from './seed';

// One request to the services with the heavy reads, over the real Cache API, with the rows it read.

/** Adds up `meta.rows_read` of what a read runs through all(), first(), raw() or batch(). Anything else throws, so that no read goes uncounted. */
export const meter = (db: DB) => {
  let rows = 0;
  const inners = new WeakMap<D1PreparedStatement, D1PreparedStatement>();
  const counted = <T>(result: D1Result<T>): D1Result<T> => {
    rows = rows + result.meta.rows_read;
    return result;
  };
  const statement = (inner: D1PreparedStatement): D1PreparedStatement => {
    const metered = new Proxy(inner, {
      get: (target, key) => {
        if (key === 'bind') return (...args: unknown[]) => statement(target.bind(...args));
        if (key === 'all') return async () => counted(await target.all());
        // first() answers without `meta`; it runs the whole statement too.
        if (key === 'first') return async () => counted(await target.all()).results[0] ?? null;
        // Nor does raw(), which drizzle reads with: the statement runs once more to be counted.
        if (key === 'raw')
          return async () => {
            counted(await target.all());
            return target.raw();
          };
        throw new Error(`the meter does not count ${String(key)}()`);
      },
    });
    inners.set(metered, inner);
    return metered;
  };
  const batch = async (statements: D1PreparedStatement[]) => (await db.$client.batch(statements.map((each) => inners.get(each) ?? each))).map(counted);
  const client = new Proxy(db.$client, {
    get: (target, key) => {
      if (key === 'prepare') return (sql: string) => statement(target.prepare(sql));
      return key === 'batch' ? batch : Reflect.get(target, key);
    },
  });
  return { db: createDB(client), rowsRead: () => rows };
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
    search: createSearchService({ boards, search: createSearchRepository(db), index: undefined, now }),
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
