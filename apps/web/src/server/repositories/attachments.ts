import { AttachmentNotFoundError } from '@bot-2ch/domain/errors';
import type { AttachmentLifecycle } from '@bot-2ch/domain/attachment-lifecycle';
import { ATTACHMENT_TTL_MS, MAX_PENDING_UPLOADS_PER_PRINCIPAL, retentionOf } from '@bot-2ch/domain/limits';
import type { AttachmentID, EpochMillis, Principal } from '@bot-2ch/domain/model';
import { errAsync, okAsync, Result } from 'neverthrow';
import type { ResultAsync } from 'neverthrow';
import type { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { storedKindOf } from '@bot-2ch/domain/stored-kind';
import type { DB } from './d1';
import { fromStorage } from './d1';
import type { AttachmentRecord, AttachmentRepository, NewAttachment, StorageQuota, UploadOutcome } from './ports';
import { ATTACHMENT_COLUMNS, attachmentColumnsOf, toAttachmentRecord } from './rows';

const LIVE = 'swept_at IS NULL AND deleted_at IS NULL AND retired_at IS NULL';

/** The UPDATE that moves a row into `lifecycle`, guarded by the state it must still be in. */
const saveStatement = (d1: D1Database, id: AttachmentID, lifecycle: AttachmentLifecycle, now: EpochMillis): D1PreparedStatement | undefined => {
  switch (lifecycle.kind) {
    case 'pending':
    case 'attached':
      // Uploads and attaching are written by insert and the numbering batch, never through save.
      return undefined;
    case 'swept':
      return lifecycle.object === 'requested'
        ? d1.prepare(`UPDATE attachments SET swept_at = ?2 WHERE id = ?1 AND attached_at IS NULL AND ${LIVE} RETURNING id`).bind(id, now)
        : d1.prepare('UPDATE attachments SET object_deleted_at = ?2 WHERE id = ?1 AND swept_at IS NOT NULL AND object_deleted_at IS NULL RETURNING id').bind(id, now);
    case 'deleted':
      // Moderation wins over retention: a retired row is deleted too, keeping its object mark.
      return lifecycle.object === 'requested'
        ? d1.prepare('UPDATE attachments SET deleted_at = ?2 WHERE id = ?1 AND swept_at IS NULL AND deleted_at IS NULL AND object_deleted_at IS NULL RETURNING id').bind(id, lifecycle.deletedAt)
        : d1
            .prepare(
              `UPDATE attachments SET deleted_at = COALESCE(deleted_at, ?2), object_deleted_at = COALESCE(object_deleted_at, ?3) WHERE id = ?1 AND swept_at IS NULL
                 AND ((deleted_at IS NOT NULL AND object_deleted_at IS NULL) OR (retired_at IS NOT NULL AND object_deleted_at IS NOT NULL AND deleted_at IS NULL)) RETURNING id`,
            )
            .bind(id, lifecycle.deletedAt, now);
    case 'retired':
      // Only an attached row whose retain_until passed retires (the guard repeats transition's).
      return lifecycle.object === 'requested'
        ? d1.prepare(`UPDATE attachments SET retired_at = ?2 WHERE id = ?1 AND attached_at IS NOT NULL AND retain_until <= ?2 AND ${LIVE} RETURNING id`).bind(id, lifecycle.retiredAt)
        : d1.prepare('UPDATE attachments SET object_deleted_at = ?2 WHERE id = ?1 AND retired_at IS NOT NULL AND object_deleted_at IS NULL RETURNING id').bind(id, now);
    default: {
      const _exhaustive: never = lifecycle;
      return _exhaustive;
    }
  }
};

const ATTACHMENT_INSERT_COLUMNS = 'id, kind, r2_key, filename, mime, bytes, sha256, width, height, alt, uploaded_by_principal, created_at, retain_until, masked';

const attachmentValues = ({ attachment, r2Key, uploadedBy }: NewAttachment): readonly (string | number | null)[] => {
  const sized = attachment.kind === 'file' ? undefined : attachment;
  return [
    attachment.id,
    storedKindOf(attachment.kind),
    r2Key,
    attachment.filename,
    attachment.mime,
    attachment.bytes,
    attachment.sha256 ?? '',
    sized?.width ?? null,
    sized?.height ?? null,
    attachment.kind === 'image' ? attachment.alt : null,
    uploadedBy,
    attachment.createdAt,
    retentionOf(attachment.bytes, attachment.createdAt),
    Number(attachment.masked),
  ];
};

export type Condition = { readonly sql: string; readonly params: readonly (string | number)[] };

/** used(principal) of design §7.5 as a SQL expression; each sum reads only its own principal index. */
export const usedBytes = (principal: Principal, excludeUpload?: AttachmentID): Condition => ({
  sql: `(SELECT COALESCE(SUM(body_r2_bytes), 0) FROM posts INDEXED BY posts_body_bytes_idx WHERE principal = ? AND body_r2_bytes IS NOT NULL) + (SELECT COALESCE(SUM(bytes), 0) FROM attachments WHERE uploaded_by_principal = ? AND object_deleted_at IS NULL) + (SELECT COALESCE(SUM(bytes), 0) FROM attachment_uploads WHERE uploaded_by_principal = ? AND verified_at IS NULL AND cleaned_at IS NULL${excludeUpload === undefined ? '' : ' AND id <> ?'})`,
  params: excludeUpload === undefined ? [principal, principal, principal] : [principal, principal, principal, excludeUpload],
});

/** The WHERE of a conditional INSERT that admits `bytes` more only while the principal stays within the quota. */
export const withinQuota = (principal: Principal, bytes: number, quota: StorageQuota): Condition => {
  const used = usedBytes(principal);
  return { sql: `${used.sql} + ? <= ?`, params: [...used.params, bytes, quota.quotaBytes] };
};

/** Uploads of a principal no post uses yet, plus its sessions that still hold a multipart upload; each count goes through a principal index. */
export const pendingUploads = (principal: Principal): Condition => ({
  sql: '(SELECT COUNT(*) FROM attachments INDEXED BY attachments_waiting_idx WHERE uploaded_by_principal = ? AND attached_at IS NULL AND swept_at IS NULL AND deleted_at IS NULL) + (SELECT COUNT(*) FROM attachment_uploads WHERE uploaded_by_principal = ? AND verified_at IS NULL AND cleaned_at IS NULL)',
  params: [principal, principal],
});

/** What a new upload is admitted by: the storage quota and the cap on uploads waiting for a post. */
export const uploadAdmission = (principal: Principal, bytes: number, quota: StorageQuota): Condition => {
  const pending = pendingUploads(principal);
  const within = withinQuota(principal, bytes, quota);
  return { sql: `${pending.sql} < ${MAX_PENDING_UPLOADS_PER_PRINCIPAL} AND ${within.sql}`, params: [...pending.params, ...within.params] };
};

/** Runs a conditional INSERT … RETURNING id, and counts in the same transaction to name what refused it. */
export const admitUpload = (d1: D1Database, insert: D1PreparedStatement, principal: Principal): ResultAsync<UploadOutcome, StorageUnavailableError> => {
  const pending = pendingUploads(principal);
  const count = d1.prepare(`SELECT ${pending.sql} AS pending`).bind(...pending.params);
  return fromStorage(d1.batch<Record<string, unknown>>([insert, count])).map(([written, counted]): UploadOutcome => {
    if (written?.results.length === 1) return 'inserted';
    return Number(counted?.results[0]?.pending) >= MAX_PENDING_UPLOADS_PER_PRINCIPAL ? 'tooManyPending' : 'overQuota';
  });
};

/** INSERT of a new attachments row as a SELECT … WHERE `onlyIf`, which inserts nothing when the condition fails. */
export const insertAttachmentStatement = (d1: D1Database, row: NewAttachment, onlyIf: Condition): D1PreparedStatement => {
  const values = attachmentValues(row);
  return d1.prepare(`INSERT INTO attachments (${ATTACHMENT_INSERT_COLUMNS}) SELECT ${values.map(() => '?').join(', ')} WHERE ${onlyIf.sql} RETURNING id`).bind(...values, ...onlyIf.params);
};

/** Binds (created_at bound, limit). The partial index holds only uploads no post uses yet, so no run walks past swept ones. */
export const EXPIRED_SQL = `SELECT ${ATTACHMENT_COLUMNS} FROM attachments INDEXED BY attachments_expiry_idx WHERE attached_at IS NULL AND ${LIVE} AND created_at <= ? ORDER BY created_at LIMIT ?`;

export const OBJECT_REQUESTED_SQL = `SELECT ${ATTACHMENT_COLUMNS} FROM attachments WHERE object_deleted_at IS NULL AND (swept_at IS NOT NULL OR deleted_at IS NOT NULL OR retired_at IS NOT NULL) ORDER BY created_at LIMIT ?`;

/** Binds (now, limit). The partial index's own terms are repeated so the planner can use it. */
export const RETIRABLE_SQL = `SELECT ${ATTACHMENT_COLUMNS} FROM attachments INDEXED BY attachments_retain_idx WHERE retain_until IS NOT NULL AND retired_at IS NULL AND retain_until <= ? AND attached_at IS NOT NULL AND swept_at IS NULL AND deleted_at IS NULL ORDER BY retain_until LIMIT ?`;

export const createAttachmentRepository = (db: DB): AttachmentRepository => {
  const d1 = db.$client;
  const select = (statement: D1PreparedStatement): ResultAsync<readonly AttachmentRecord[], StorageUnavailableError> =>
    fromStorage(statement.all()).andThen(({ results }) => Result.combine(results.map(toAttachmentRecord)));

  return {
    insert: (row, quota) => admitUpload(d1, insertAttachmentStatement(d1, row, uploadAdmission(row.uploadedBy, row.attachment.bytes, quota)), row.uploadedBy),
    usage: (principal, excludeUpload) => {
      const used = usedBytes(principal, excludeUpload);
      return fromStorage(
        d1
          .prepare(`SELECT ${used.sql} AS used`)
          .bind(...used.params)
          .first<{ used: number }>(),
      ).map((row) => row?.used ?? 0);
    },
    require: (attachmentID) =>
      select(d1.prepare(`SELECT ${ATTACHMENT_COLUMNS} FROM attachments WHERE id = ?`).bind(attachmentID)).andThen(([record]) =>
        record === undefined ? errAsync(new AttachmentNotFoundError(attachmentID)) : okAsync(record),
      ),
    lookup: (ids) => select(d1.prepare(`SELECT ${ATTACHMENT_COLUMNS} FROM attachments WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(ids))),
    ofPost: (threadID, no) =>
      select(
        d1.prepare(`SELECT ${attachmentColumnsOf('a')} FROM post_attachments pa JOIN attachments a ON a.id = pa.attachment_id WHERE pa.thread_id = ? AND pa.no = ? ORDER BY pa.idx`).bind(threadID, no),
      ),
    ofThread: (threadID) =>
      select(d1.prepare(`SELECT ${attachmentColumnsOf('a')} FROM post_attachments pa JOIN attachments a ON a.id = pa.attachment_id WHERE pa.thread_id = ? ORDER BY pa.no, pa.idx`).bind(threadID)),
    save: (attachmentID, lifecycle, now) => {
      const statement = saveStatement(d1, attachmentID, lifecycle, now);
      if (statement === undefined) return okAsync(false);
      return fromStorage(statement.all()).map(({ results }) => results.length === 1);
    },
    listExpired: (now, limit) => select(d1.prepare(EXPIRED_SQL).bind(now - ATTACHMENT_TTL_MS, limit)),
    listObjectRequested: (limit) => select(d1.prepare(OBJECT_REQUESTED_SQL).bind(limit)),
    listRetirable: (now, limit) => select(d1.prepare(RETIRABLE_SQL).bind(now, limit)),
  };
};
