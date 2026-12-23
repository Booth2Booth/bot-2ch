import type { DB } from './d1';
import { fromStorage } from './d1';
import { toPostSummary } from './latest';
import type { PostSummaryDBRow } from './latest';
import type { ReplyRepository } from './ports';
import { repliesSQL } from './replies-sql';

type ReplyDBRow = PostSummaryDBRow & { readonly exact: number };

export const createReplyRepository = (db: DB): ReplyRepository => {
  const d1 = db.$client;
  return {
    page: (threadID, no, before, limit) => {
      const { sql, binds } = repliesSQL({ threadID, no, before, limit });
      return fromStorage(
        d1
          .prepare(sql)
          .bind(...binds)
          .all<ReplyDBRow>(),
      ).map(({ results }) => results.map((row) => ({ ...toPostSummary(row), exact: row.exact === 1 })));
    },
  };
};
