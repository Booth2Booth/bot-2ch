import { BoardNotFoundError } from '@bot-2ch/domain/errors';
import type { BoardSlug } from '@bot-2ch/domain/model';
import { err, ok } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import { createBoardRepository } from '../../src/server/repositories/boards';
import { createCountRepository } from '../../src/server/repositories/counts';
import { postsPerThreadSQL } from '../../src/server/repositories/counts-sql';
import type { BoardRepository, CountRepository } from '../../src/server/repositories/ports';
import { env } from 'cloudflare:workers';
import { listBoardsSQL } from '../../src/server/repositories/boards-sql';
import { ALICE, NOW, OTHER_THREAD, resetDB, seedBoard, seedThread, THREAD } from './seed';

const slug = (value: string) => value as BoardSlug;
let boards: BoardRepository;
let counts: CountRepository;
const WINDOW = { since: NOW - 86_400_000, until: NOW };
const NO_COUNTS = { counts: [] };
const order = { sort: 'new', direction: 'desc' } as const;

beforeEach(async () => {
  const db = await resetDB();
  boards = createBoardRepository(db);
  counts = createCountRepository(db);
});

describe('board repository', () => {
  it('inserts a board and reads it back', async () => {
    const board = { slug: slug('news'), title: 'News', description: 'd', createdAt: NOW, lastPostedAt: NOW };

    expect(await boards.insert(board, ALICE)).toEqual(ok('inserted'));
    expect(await boards.require(slug('news'))).toEqual(ok(board));
  });

  it('reports a taken slug, deleted boards included', async () => {
    await seedBoard('gone', { deletedAt: 5 });
    const board = { slug: slug('gone'), title: 'x', description: '', createdAt: NOW, lastPostedAt: NOW };

    expect(await boards.insert(board, ALICE)).toEqual(ok('taken'));
    expect(await boards.require(slug('gone'))).toEqual(err(new BoardNotFoundError(slug('gone'))));
    expect((await boards.requireAny(slug('gone'))).map((found) => found.title)).toEqual(ok('GONE'));
  });

  it('lists live boards newest first with a keyset position', async () => {
    await seedBoard('aa', { createdAt: 3 });
    await seedBoard('bb', { createdAt: 2 });
    await seedBoard('cc', { createdAt: 2 });
    await seedBoard('dd', { createdAt: 9, deletedAt: 10 });

    const slugs = async (after?: { at: number; id: string }) =>
      (await boards.list({ order, ...NO_COUNTS, ...(after === undefined ? {} : { after }), limit: 10 })).map((rows) => rows.map((row) => row.board.slug));

    expect(await slugs()).toEqual(ok(['aa', 'cc', 'bb']));
    expect(await slugs({ at: 2, id: 'cc' })).toEqual(ok(['bb']));
    expect(await slugs({ at: 3, id: 'aa' })).toEqual(ok(['cc', 'bb']));
    expect((await boards.list({ order, ...NO_COUNTS, limit: 1 })).map((rows) => rows.length)).toEqual(ok(1));
  });

  describe('posts_24h', () => {
    const THIRD = '01JFZ8Y3X5K7M9N0P1Q2R3S4TC';
    const seqs = { next: 0 };
    const post = async (thread: string, no: number, createdAt: number, deletedAt: number | null = null) => {
      seqs.next += 1;
      await env.DB.prepare(
        "INSERT INTO posts (thread_id, no, seq, author_name, principal, body_inline, body_chars, text_chars, excerpt, created_at, deleted_at) VALUES (?, ?, ?, 'a', 'a', 'x', 1, 1, 'x', ?, ?)",
      )
        .bind(thread, no, seqs.next, createdAt, deletedAt)
        .run();
    };
    const inWindow = async () => (await counts.postsPerThread(WINDOW.since, WINDOW.until))._unsafeUnwrap();
    const listed = async () => (await boards.list({ order, counts: await inWindow(), limit: 10 })).map((rows) => rows.map((row) => [row.board.slug, row.posts24h]));

    beforeEach(async () => {
      await seedBoard('aa', { createdAt: 3 });
      await seedBoard('bb', { createdAt: 2 });
      await seedBoard('quiet', { createdAt: 1 });
      await seedThread(THREAD, { board: 'aa' });
      await seedThread(OTHER_THREAD, { board: 'bb', postCount: 1000, archived: true });
      await seedThread(THIRD, { board: 'aa', deletedAt: 9 });
    });

    it('counts the window edges: since is in, a millisecond before is out, a millisecond after until is out', async () => {
      await post(THREAD, 1, WINDOW.since);
      await post(THREAD, 2, WINDOW.since - 1);
      await post(THREAD, 3, WINDOW.until);
      await post(THREAD, 4, WINDOW.until + 1);

      expect(await listed()).toEqual(
        ok([
          ['aa', 2],
          ['bb', 0],
          ['quiet', 0],
        ]),
      );
    });

    it('leaves out deleted posts and the posts of a deleted thread, and counts full and archived threads', async () => {
      await post(THREAD, 1, NOW - 10);
      await post(THREAD, 2, NOW - 10, 5);
      await post(THIRD, 1, NOW - 10);
      await post(OTHER_THREAD, 1, NOW - 10);
      await post(OTHER_THREAD, 2, NOW - 20);

      expect(await listed()).toEqual(
        ok([
          ['aa', 1],
          ['bb', 2],
          ['quiet', 0],
        ]),
      );
    });

    it('keeps the count of a board across pages', async () => {
      await post(THREAD, 1, NOW - 10);
      await post(OTHER_THREAD, 1, NOW - 10);
      const first = await boards.list({ order, counts: await inWindow(), limit: 1 });
      const second = await boards.list({ order, counts: await inWindow(), after: { at: 3, id: 'aa' }, limit: 1 });

      expect(first.map((rows) => rows.map((row) => row.posts24h))).toEqual(ok([1]));
      expect(second.map((rows) => rows.map((row) => [row.board.slug, row.posts24h]))).toEqual(ok([['bb', 1]]));
    });

    it('drops a thread deleted after the count', async () => {
      await post(THREAD, 1, NOW - 10);
      const before = await inWindow();
      await env.DB.prepare('UPDATE threads SET deleted_at = 1 WHERE id = ?').bind(THREAD).run();

      expect((await boards.list({ order, counts: before, limit: 1 })).map((rows) => rows.map((row) => row.posts24h))).toEqual(ok([0]));
    });

    it.each([
      ['counts from the live-post index alone', postsPerThreadSQL(WINDOW.since, WINDOW.until), /SEARCH posts USING COVERING INDEX posts_created_idx \(created_at>\? AND created_at<\?\)/],
      ['lists without reading posts, looking the counted threads up', listBoardsSQL({ order, counts: [], limit: 10 }), /SEARCH t USING INDEX \S+ \(id=\?\)/],
    ])('%s', async (_name, { sql, binds }, expected) => {
      const plan = await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .bind(...binds)
        .all<{ detail: string }>();
      const detail = plan.results.map((row) => row.detail).join('\n');

      expect(detail).toMatch(expected);
      expect(detail).not.toMatch(/SCAN posts|SCAN t\b|SCAN threads/);
    });
  });
});
