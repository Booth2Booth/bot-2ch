import type { HotCandidate } from '@bot-2ch/domain/hot';
import { postsPerThreadSQL, THREADS_PER_BOARD_SQL } from './counts-sql';
import type { DB } from './d1';
import { fromStorage, prepare } from './d1';
import type { BoardThreads, CountRepository } from './ports';

export const createCountRepository = (db: DB): CountRepository => ({
  postsPerThread: (since, until) => {
    const { sql, binds } = postsPerThreadSQL(since, until);
    return fromStorage(prepare(db.$client, sql, binds).all<HotCandidate>()).map(({ results }) => results);
  },
  threadsPerBoard: () => fromStorage(db.$client.prepare(THREADS_PER_BOARD_SQL).all<BoardThreads>()).map(({ results }) => results),
});
