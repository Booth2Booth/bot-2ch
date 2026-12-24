import type { EpochMillis, ThreadID } from '@bot-2ch/domain/model';
import { textErasureOf } from '@bot-2ch/domain/text-erasure';
import type { DB } from './d1';
import { fromStorage, prepare } from './d1';
import type { ErasureTarget, TextErasureRepository } from './ports';
import type { Fragment } from './sql';
import { dueDigestsSQL, duePostsSQL, dueThreadsSQL, eraseDigestSQL, erasePostSQL, eraseThreadSQL } from './text-erasure-sql';

type ThreadRow = { readonly id: string; readonly deleted_at: number };
type PostRow = { readonly seq: number; readonly deleted_at: number };
type DigestRow = { readonly thread_id: string; readonly version: number; readonly deleted_at: number };

const erasureSQL = (target: ErasureTarget, deletedBy: EpochMillis, now: EpochMillis): readonly Fragment[] => {
  switch (target.kind) {
    case 'thread':
      return eraseThreadSQL(target.threadID, deletedBy, now);
    case 'post':
      return [erasePostSQL(target.seq, deletedBy, now)];
    case 'digest':
      return [eraseDigestSQL(target.threadID, target.version, deletedBy)];
    default: {
      const _exhaustive: never = target;
      return _exhaustive;
    }
  }
};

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
    listDigests: (deletedBy, limit) => {
      const { sql, binds } = dueDigestsSQL(deletedBy, limit);
      return fromStorage(prepare(d1, sql, binds).all<DigestRow>()).map(({ results }) =>
        results.map((row) => ({ target: { kind: 'digest', threadID: row.thread_id as ThreadID, version: row.version }, state: textErasureOf(row.deleted_at, null) })),
      );
    },
    erase: (target, deletedBy, now) => fromStorage(d1.batch(erasureSQL(target, deletedBy, now).map(({ sql, binds }) => prepare(d1, sql, binds)))).map(() => undefined),
  };
};
