import { ARCHIVED_BOARD } from '@bot-2ch/domain/body-archive';
import type { BoardSlug } from '@bot-2ch/domain/model';
import { archivableBodiesSQL, switchBodySQL } from './body-archive-sql';
import type { DB } from './d1';
import { fromStorage, prepare } from './d1';
import type { BodyArchiveRepository } from './ports';

type BodyRow = { readonly seq: number; readonly text: string; readonly created_at: number; readonly body_chars: number };

/** The bodies of old memory posts that move from D1 to R2 (body-archive). */
export const createBodyArchiveRepository = (db: DB): BodyArchiveRepository => {
  const d1 = db.$client;
  return {
    list: (createdBy, limit) => {
      const { sql, binds } = archivableBodiesSQL(ARCHIVED_BOARD as BoardSlug, createdBy, limit);
      return fromStorage(prepare(d1, sql, binds).all<BodyRow>()).map(({ results }) =>
        results.map(({ seq, text, created_at, body_chars }) => ({ seq, text, state: { kind: 'inline', createdAt: created_at, chars: body_chars } })),
      );
    },
    switchBody: (body) => fromStorage(d1.batch(switchBodySQL(body).map(({ sql, binds }) => prepare(d1, sql, binds)))).map((results) => (results.at(-1)?.meta.changes ?? 0) > 0),
  };
};
