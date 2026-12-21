import type { ThreadID } from '@bot-2ch/domain/model';
import type { ShareToken } from '@bot-2ch/domain/share-token';
import type { DB } from './d1';
import { fromStorage } from './d1';
import type { ShareRepository } from './ports';

const LIVE_OF = 'SELECT token FROM thread_shares WHERE thread_id = ?1 AND revoked_at IS NULL';

export const createShareRepository = (db: DB): ShareRepository => {
  const d1 = db.$client;
  return {
    liveOf: (threadID) => fromStorage(d1.prepare(LIVE_OF).bind(threadID).first<{ token: ShareToken }>()).map((row) => row?.token ?? null),
    // One batch is one transaction: the reread sees the row that won, this insert's or a concurrent publish's.
    insert: (share) =>
      fromStorage(
        d1.batch([
          d1
            .prepare('INSERT INTO thread_shares (token, thread_id, created_by_principal, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT DO NOTHING')
            .bind(share.token, share.threadID, share.createdByPrincipal, share.createdAt),
          d1.prepare(LIVE_OF).bind(share.threadID),
        ]),
      ).map(([, live]) => {
        const [row] = (live?.results ?? []) as readonly { token: ShareToken }[];
        return row?.token ?? null;
      }),
    revoke: (threadID, now) => fromStorage(d1.prepare('UPDATE thread_shares SET revoked_at = ?2 WHERE thread_id = ?1 AND revoked_at IS NULL').bind(threadID, now).run()).map(() => undefined),
    resolve: (token) =>
      fromStorage(
        d1
          .prepare(
            `SELECT s.thread_id FROM thread_shares s JOIN threads t ON t.id = s.thread_id JOIN boards b ON b.slug = t.board_slug
             WHERE s.token = ?1 AND s.revoked_at IS NULL AND t.deleted_at IS NULL AND b.deleted_at IS NULL`,
          )
          .bind(token)
          .first<{ thread_id: ThreadID }>(),
      ).map((row) => row?.thread_id ?? null),
    ownsAttachment: (threadID, attachmentID) =>
      fromStorage(
        d1
          .prepare(
            `SELECT 1 AS found FROM post_attachments pa JOIN posts p ON p.thread_id = pa.thread_id AND p.no = pa.no
             WHERE pa.attachment_id = ?2 AND pa.thread_id = ?1 AND p.deleted_at IS NULL`,
          )
          .bind(threadID, attachmentID)
          .first(),
      ).map((row) => row !== null),
  };
};
