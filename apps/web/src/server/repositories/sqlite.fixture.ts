import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Fragment } from './sql';

// An in-memory SQLite (Node's, with FTS5) holding every D1 migration, for the pure SQL builders' tests. The workers
// tests check the same SQL on D1; these run where mutation testing reaches.

const MIGRATIONS = join(import.meta.dirname, '../../db/migrations');

export const migratedSQLite = (): DatabaseSync => {
  const db = new DatabaseSync(':memory:');
  for (const name of readdirSync(MIGRATIONS)
    .filter((file) => file.endsWith('.sql'))
    .toSorted())
    db.exec(readFileSync(join(MIGRATIONS, name), 'utf8'));
  return db;
};

export const rowsOf = <Row>(db: DatabaseSync, { sql, binds }: Fragment): readonly Row[] => db.prepare(sql).all(...binds) as Row[];

export type BoardSeed = { readonly slug: string; readonly createdAt: number; readonly deletedAt?: number };
export type ThreadSeed = { readonly id: string; readonly board: string; readonly title?: string; readonly createdAt: number; readonly lastPostedAt: number; readonly deletedAt?: number };
export type PostSeed = {
  readonly thread: string;
  readonly no: number;
  readonly seq: number;
  readonly text: string;
  readonly textChars?: number;
  /** What the body column holds when it is not `text`: null for a body in R2. */
  readonly body?: string | null;
  readonly searchText?: string;
  readonly name?: string;
  readonly trip?: string;
  readonly createdAt?: number;
  readonly deletedAt?: number;
};

export const seedBoard = (db: DatabaseSync, board: BoardSeed): void => {
  db.prepare("INSERT INTO boards (slug, title, description, created_by_principal, created_at, deleted_at) VALUES (?, ?, '', 'a', ?, ?)").run(
    board.slug,
    board.slug,
    board.createdAt,
    board.deletedAt ?? null,
  );
};

export const seedThread = (db: DatabaseSync, thread: ThreadSeed): void => {
  db.prepare("INSERT INTO threads (id, board_slug, title, created_by_principal, created_at, last_posted_at, post_count, deleted_at) VALUES (?, ?, ?, 'a', ?, ?, 0, ?)").run(
    thread.id,
    thread.board,
    thread.title ?? thread.id,
    thread.createdAt,
    thread.lastPostedAt,
    thread.deletedAt ?? null,
  );
};

export const seedPost = (db: DatabaseSync, post: PostSeed): void => {
  const body = post.body === undefined ? post.text : post.body;
  db.prepare(
    "INSERT INTO posts (thread_id, no, seq, author_name, author_trip, principal, body_inline, body_r2_key, body_chars, text_chars, search_text, excerpt, created_at, deleted_at) VALUES (?, ?, ?, ?, ?, 'a', ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(
    post.thread,
    post.no,
    post.seq,
    post.name ?? 'a',
    post.trip ?? null,
    body,
    body === null ? `bodies/${post.seq}` : null,
    post.text.length,
    post.textChars ?? post.text.length,
    post.searchText ?? null,
    post.text,
    post.createdAt ?? 100,
    post.deletedAt ?? null,
  );
};

/** An attachment on an existing post. */
export const seedPostAttachment = (db: DatabaseSync, { thread, no, id }: { readonly thread: string; readonly no: number; readonly id: string }): void => {
  db.prepare("INSERT INTO attachments (id, kind, r2_key, filename, mime, bytes, sha256, uploaded_by_principal, created_at) VALUES (?, 'file', 'k', 'f', 'm', 1, 's', 'a', 0)").run(id);
  db.prepare('INSERT INTO post_attachments (thread_id, no, idx, attachment_id) VALUES (?, ?, 0, ?)').run(thread, no, id);
};
