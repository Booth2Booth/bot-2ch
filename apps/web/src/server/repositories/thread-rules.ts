import type { DB } from './d1';
import { fromStorage, prepare } from './d1';
import type { ThreadRuleRepository } from './ports';
import { setThreadRuleSQL } from './thread-rules-sql';

export const createThreadRuleRepository = (db: DB): ThreadRuleRepository => ({
  set: (threadID, rule) => {
    const { sql, binds } = setThreadRuleSQL(threadID, rule);
    return fromStorage(prepare(db.$client, sql, binds).all()).map(({ results }) => results.length === 1);
  },
});
