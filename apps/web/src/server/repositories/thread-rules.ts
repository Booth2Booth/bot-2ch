import type { DB } from './d1';
import { fromStorage, prepare } from './d1';
import type { ThreadRulesRepository } from './ports';
import { setThreadRulesSQL } from './thread-rules-sql';

export const createThreadRulesRepository = (db: DB): ThreadRulesRepository => ({
  set: (threadID, rules) => {
    const { sql, binds } = setThreadRulesSQL(threadID, rules);
    return fromStorage(prepare(db.$client, sql, binds).all()).map(({ results }) => results.length === 1);
  },
});
