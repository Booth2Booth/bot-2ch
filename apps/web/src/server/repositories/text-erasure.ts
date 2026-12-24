import type { ThreadID } from '@bot-2ch/domain/model';
import { textErasureOf } from '@bot-2ch/domain/text-erasure';
import type { DB } from './d1';
import { fromStorage, prepare } from './d1';
import type { TextErasureRepository } from './ports';
import { duePostsSQL, dueThreadsSQL, erasePostSQL, eraseThreadSQL } from './text-erasure-sql';

type ThreadRow = { readonly id: string; readonly deleted_at: number };
type PostRow = { readonly seq: number; readonly deleted_at: number };

/** The texts of deleted posts and threads that are due to be erased (text-erasure). */
export const createTextErasureRepository = (db: DB): TextErasureRepository => {
  const d1 = db.$client;
  return {
    listThreads: (deletedBy, limit) => {
      const { sql, binds } = dueThreadsSQL(deletedBy, limit);
      return fromStorage(prepare(d1, sql, binds).all<ThreadRow>()).map(({ results }) =>
        results.map((row) => ({ target: { kind: 'thread', threadID: row.id as ThreadID }, state: textErasureOf(row.deleted_at, null) })),
      );
    },
    listPosts: (deletedBy, limit) => {
      const { sql, binds } = duePostsSQL(deletedBy, limit);
      return fromStorage(prepare(d1, sql, binds).all<PostRow>()).map(({ results }) => results.map((row) => ({ target: { kind: 'post', seq: row.seq }, state: textErasureOf(row.deleted_at, null) })));
    },
    erase: (target, deletedBy, now) => {
      const statements = target.kind === 'thread' ? eraseThreadSQL(target.threadID, deletedBy, now) : [erasePostSQL(target.seq, deletedBy, now)];
      return fromStorage(d1.batch(statements.map(({ sql, binds }) => prepare(d1, sql, binds)))).map(() => undefined);
    },
  };
};
