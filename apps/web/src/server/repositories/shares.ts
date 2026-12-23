import type { ThreadID } from '@bot-2ch/domain/model';
import type { ShareToken } from '@bot-2ch/domain/share-token';
import type { DB } from './d1';
import { fromStorage } from './d1';
import type { ListedShare, ShareRepository } from './ports';

const LIVE_OF = 'SELECT token FROM thread_shares WHERE thread_id = ?1 AND revoked_at IS NULL';

/** The shares the share host opens: what `resolve` answers and what `list` holds (specs/thread-share.qnt listedIffResolves). */
const FROM_OPEN_SHARES = `FROM thread_shares s JOIN threads t ON t.id = s.thread_id JOIN boards b ON b.slug = t.board_slug
  WHERE s.revoked_at IS NULL AND t.deleted_at IS NULL AND b.deleted_at IS NULL`;

const LIST = `SELECT s.token, s.thread_id AS threadID, t.board_slug AS board, t.title, s.created_at AS publishedAt ${FROM_OPEN_SHARES}
  ORDER BY s.created_at DESC, s.thread_id DESC LIMIT ?1`;

export const createShareRepository = (db: DB): ShareRepository => {
  const d1 = db.$client;
  return {
    liveOf: (threadID) => fromStorage(d1.prepare(LIVE_OF).bind(threadID).first<{ token: ShareToken }>()).map((row) => row?.token ?? null),
    // One batch is one transaction: the reread sees the row that won, this insert's or a concurrent publish's.
    insert: (share) =>
      fromStorage(
        d1.batch([
          d1
            .prepare(
              `INSERT INTO thread_shares (token, thread_id, created_by_principal, created_at) SELECT ?1, ?2, ?3, ?4
             WHERE NOT EXISTS (SELECT 1 FROM banned_principals WHERE principal = ?3) ON CONFLICT DO NOTHING`,
            )
            .bind(share.token, share.threadID, share.createdByPrincipal, share.createdAt),
          d1.prepare(LIVE_OF).bind(share.threadID),
        ]),
      ).map(([, live]) => {
        const [row] = (live?.results ?? []) as readonly { token: ShareToken }[];
        return row?.token ?? null;
      }),
    revoke: (threadID, token, now) =>
      fromStorage(d1.prepare('UPDATE thread_shares SET revoked_at = ?3 WHERE thread_id = ?1 AND token = ?2 AND revoked_at IS NULL').bind(threadID, token, now).run()).map(() => undefined),
    resolve: (token) => fromStorage(d1.prepare(`SELECT s.thread_id ${FROM_OPEN_SHARES} AND s.token = ?1`).bind(token).first<{ thread_id: ThreadID }>()).map((row) => row?.thread_id ?? null),
    list: (limit) => fromStorage(d1.prepare(LIST).bind(limit).all<ListedShare>()).map(({ results }) => results),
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
