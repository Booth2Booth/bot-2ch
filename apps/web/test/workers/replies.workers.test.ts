import { env } from 'cloudflare:workers';
import type { PostNo } from '@bot-2ch/domain/model';
import { ok } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import type { NewPost, PostRepository, ReplyRepository } from '../../src/server/repositories/ports';
import { createPostRepository } from '../../src/server/repositories/posts';
import { createReplyRepository } from '../../src/server/repositories/replies';
import { repliesSQL } from '../../src/server/repositories/replies-sql';
import { ALICE, NOW, OTHER_THREAD, resetDB, seedBoard, seedThread, THREAD } from './seed';

const no = (n: number) => n as PostNo;
const link = (n: number) => `https://bbs.example/news/${THREAD}#res-${n}`;

const newPost = (text: string, fields: Partial<NewPost> = {}): NewPost => ({
  principal: ALICE,
  author: { name: '名無し', trip: null },
  body: { kind: 'inline', text },
  bodyChars: text.length,
  textChars: text.length,
  searchText: null,
  excerpt: text.slice(0, 280),
  replyTo: [],
  corrects: [],
  mentions: [],
  attachmentIDs: [],
  now: NOW,
  ...fields,
});

let posts: PostRepository;
let replies: ReplyRepository;

beforeEach(async () => {
  const db = await resetDB();
  posts = createPostRepository(db);
  replies = createReplyRepository(db);
  await seedBoard();
  await seedBoard('misc');
  await seedThread(THREAD);
  await seedThread(OTHER_THREAD, { board: 'misc', title: 'other' });
});

const page = async (n: number, before?: number, limit = 10) => (await replies.page(THREAD, no(n), before, limit)).map((rows) => rows.map((row) => [row.threadID, row.no, row.exact]));

describe('the replies to a post on D1', () => {
  it('finds >>N in the thread and links from another thread, and drops deleted ones', async () => {
    await posts.append(THREAD, newPost('first'));
    await posts.append(THREAD, newPost('>>1', { replyTo: [no(1)] }));
    await posts.append(OTHER_THREAD, newPost(`${'前置き'.repeat(200)} ${link(1)}`));

    expect(await page(1)).toEqual(
      ok([
        [OTHER_THREAD, 1, true],
        [THREAD, 2, true],
      ]),
    );
    expect(await page(1, 3)).toEqual(ok([[THREAD, 2, true]]));

    await env.DB.prepare('UPDATE threads SET deleted_at = 1 WHERE id = ?').bind(OTHER_THREAD).run();
    expect(await page(1)).toEqual(ok([[THREAD, 2, true]]));
  });

  // D1 refuses LIKE and GLOB patterns over 50 bytes; the largest post number makes the longest one.
  it('checks the longest number and tells it from a shorter one', async () => {
    await posts.append(OTHER_THREAD, newPost(link(1000)));

    expect(await page(1000)).toEqual(ok([[OTHER_THREAD, 1, true]]));
    expect(await page(100)).toEqual(ok([[OTHER_THREAD, 1, false]]));
  });

  it('seeks the replies and the text index, never the whole posts table', async () => {
    const { sql, binds } = repliesSQL({ threadID: THREAD, no: no(1), before: 9, limit: 10 });
    const plan = await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`)
      .bind(...binds)
      .all<{ detail: string }>();
    const detail = plan.results.map((row) => row.detail).join('\n');

    expect(detail).toMatch(/SEARCH r USING (COVERING )?INDEX post_replies_to_idx \(thread_id=\? AND to_no=\?\)/);
    expect(detail).toMatch(/SCAN f VIRTUAL TABLE INDEX/);
    expect(detail).not.toMatch(/SCAN (p|t|b|r)\b/);
  });
});
