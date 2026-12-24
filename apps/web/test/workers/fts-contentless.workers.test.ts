import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { trigramsOf } from '../../src/server/repositories/full-text-sql';
import { resetDB } from './seed';

const LIVE = 'T0000000000000000000000001';
const GONE = 'T0000000000000000000000002';
const ELSEWHERE = 'T0000000000000000000000003';

const tableNames = async (db: D1Database): Promise<readonly string[]> =>
  (await db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'posts_fts%' ORDER BY name").all<{ name: string }>()).results.map((row) => row.name);

const matches = async (db: D1Database, query: string): Promise<readonly number[]> =>
  (await db.prepare('SELECT rowid AS seq FROM posts_fts WHERE posts_fts MATCH ? ORDER BY rowid').bind(query).all<{ seq: number }>()).results.map((row) => row.seq);

const QUERIES = ['"雑談ス"', '"MEMORY"', '"ent"', '"雑談"'];
const TRIGRAMS = ['雑談ス', 'MEMORY', '雑談スレの'].map(trigramsOf);

/** Rows written while 0012 is the newest migration, deleted the way the app deletes them (an UPDATE after the insert). */
const seedBefore = async (db: D1Database): Promise<void> => {
  const post = (thread: string, seq: number, body: string | null, extra: { readonly excerpt?: string; readonly searchText?: string } = {}) =>
    db
      .prepare(
        `INSERT INTO posts (thread_id, no, seq, author_name, principal, body_inline, body_r2_key, body_chars, text_chars, search_text, excerpt, created_at)
         VALUES (?1, ?2, ?2, 'b', 'a', ?3, ?4, 1, 1, ?5, ?6, 1)`,
      )
      .bind(thread, seq, body, body === null ? `bodies/${seq}` : null, extra.searchText ?? null, extra.excerpt ?? body ?? '');
  await db.batch([
    db.prepare("INSERT INTO boards (slug, title, description, created_by_principal, created_at) VALUES ('news', 'News', '', 'a', 1), ('old', 'Old', '', 'a', 1)"),
    db.prepare(
      `INSERT INTO threads (id, board_slug, title, created_by_principal, created_at, last_posted_at, post_count)
       VALUES ('${LIVE}', 'news', 't', 'a', 1, 1, 9), ('${GONE}', 'news', 'g', 'a', 1, 1, 1), ('${ELSEWHERE}', 'old', 'o', 'a', 1, 1, 1)`,
    ),
    post(LIVE, 1, '今日の雑談スレです'),
    post(LIVE, 2, `${'あ'.repeat(8192)}雑談スレ`),
    post(LIVE, 3, '```ui\n{}\n```', { searchText: '雑談スレの表' }),
    post(LIVE, 4, null, { excerpt: '雑談スレの要約' }),
    post(LIVE, 5, '雑談スレ、消された'),
    post(LIVE, 6, 'Agent memory notes'),
    post(GONE, 7, '雑談スレ、スレッドごと'),
    post(ELSEWHERE, 8, '雑談スレ、板ごと'),
    db.prepare('UPDATE posts SET deleted_at = 2 WHERE seq = 5'),
    db.prepare(`UPDATE threads SET deleted_at = 2 WHERE id = '${GONE}'`),
    db.prepare("UPDATE boards SET deleted_at = 2 WHERE slug = 'old'"),
  ]);
};

describe('the posts_fts migrations on existing data', () => {
  it('contentless: keeps every match the old index had, without the copy of the text', async () => {
    const db = env.MIGRATION_DB;
    const migrations = env.TEST_MIGRATIONS;
    const cut = migrations.findIndex((migration) => migration.name.includes('fts_contentless'));
    expect(cut).toBeGreaterThan(0);
    await applyD1Migrations(db, migrations.slice(0, cut));
    await seedBefore(db);
    const before = await Promise.all(QUERIES.map((query) => matches(db, query)));
    expect(await tableNames(db)).toContain('posts_fts_content');

    await applyD1Migrations(db, migrations.slice(0, cut + 1));

    expect(await tableNames(db)).not.toContain('posts_fts_content');
    expect(await Promise.all(QUERIES.map((query) => matches(db, query)))).toEqual(before);
    expect(before).toEqual([[1, 3, 4], [6], [6], []]);
    await db.prepare("INSERT INTO posts_fts (posts_fts) VALUES ('integrity-check')").run();
  });

  it('without positions: keeps every match, and the triggers go on', async () => {
    const db = env.MIGRATION_DB;
    const before = await Promise.all(TRIGRAMS.map((query) => matches(db, query)));
    await expect(matches(db, '"MEMORY"')).resolves.toEqual([6]);

    await applyD1Migrations(db, env.TEST_MIGRATIONS);

    expect(await Promise.all(TRIGRAMS.map((query) => matches(db, query)))).toEqual(before);
    expect(before).toEqual([[1, 3, 4], [6], [3, 4]]);
    await expect(matches(db, '"MEMORY"')).rejects.toThrow('phrase');
    await db.prepare('UPDATE posts SET deleted_at = 3 WHERE seq = 4').run();
    expect(await matches(db, trigramsOf('雑談スレの'))).toEqual([3]);
    await db.prepare("INSERT INTO posts_fts (posts_fts) VALUES ('integrity-check')").run();
  });
});

describe('the contentless posts_fts triggers', () => {
  it('indexes a new post, drops it on soft delete, and survives the later hard delete', async () => {
    await resetDB();
    const db = env.DB;
    await db.batch([
      db.prepare("INSERT INTO boards (slug, title, description, created_by_principal, created_at) VALUES ('news', 'News', '', 'a', 1)"),
      db.prepare(`INSERT INTO threads (id, board_slug, title, created_by_principal, created_at, last_posted_at, post_count) VALUES ('${LIVE}', 'news', 't', 'a', 1, 1, 2)`),
      db.prepare(
        `INSERT INTO posts (thread_id, no, seq, author_name, principal, body_inline, body_chars, text_chars, excerpt, created_at)
         VALUES ('${LIVE}', 1, 1, 'b', 'a', '雑談スレ一', 1, 1, 'x', 1), ('${LIVE}', 2, 2, 'b', 'a', '雑談スレ二', 1, 1, 'x', 1)`,
      ),
    ]);
    expect(await matches(db, '"雑談ス"')).toEqual([1, 2]);

    await db.prepare('UPDATE posts SET deleted_at = 3 WHERE seq = 1').run();
    expect(await matches(db, '"雑談ス"')).toEqual([2]);

    await db.prepare(`UPDATE threads SET deleted_at = 4 WHERE id = '${LIVE}'`).run();
    await db.prepare('DELETE FROM posts').run();
    expect(await matches(db, '"雑談ス"')).toEqual([]);
    await db.prepare("INSERT INTO posts_fts (posts_fts) VALUES ('integrity-check')").run();
  });
});
