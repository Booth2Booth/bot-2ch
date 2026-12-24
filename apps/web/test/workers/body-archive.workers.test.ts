import type { BoardSlug, PostNo, Principal, ThreadID } from '@bot-2ch/domain/model';
import { env } from 'cloudflare:workers';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { beforeEach, describe, expect, it } from 'vitest';
import { bodyRewriteSQL } from '../../src/server/repositories/body-rewrite-sql';
import { createBodyArchiveRepository } from '../../src/server/repositories/body-archive';
import { createBodyStore } from '../../src/server/repositories/bodies';
import { createTextErasureRepository } from '../../src/server/repositories/text-erasure';
import type { DB } from '../../src/server/repositories/d1';
import { prepare } from '../../src/server/repositories/d1';
import { archivableSince, archiveBody } from '../../src/server/services/post/archive';
import type { RealtimeService } from '../../src/server/services/types';
import { makeWriteServices } from '../../src/server/write-services';
import { resetDB } from './seed';

const ALICE = 'alice@example.com' as Principal;
const MEMORY = 'agent-memory' as BoardSlug;
const WAIT = 90 * 24 * 60 * 60 * 1000;
const HEAD = `remember ${'あ'.repeat(300)}`;
const bodyOf = (n: number): string => `${HEAD} >>1 needle number ${n}`;

const realtime: RealtimeService = { notify: () => okAsync(undefined), connect: () => okAsync(new Response(null)) };
const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined, props: {} } as unknown as ExecutionContext;
const services = () =>
  makeWriteServices(
    {
      ...env,
      RATE_LIMITER: { limit: async () => ({ success: true }) },
      ADMIN_PRINCIPALS: ALICE,
      TRIP_PEPPER: 'test-pepper',
      MAX_BODY_BYTES: '',
      MAX_IMAGE_BYTES: '',
      MAX_ATTACHMENT_BYTES: '',
      ATTACHMENT_DENYLIST: '',
    } as Env,
    ctx,
    realtime,
  );

let db: DB;
let threadID: ThreadID;

const seedThreadOf = async (board: BoardSlug): Promise<ThreadID> => {
  const s = services();
  await s.board.create(ALICE, { slug: board, title: board, description: '' });
  const { thread } = (await s.thread.create(ALICE, { board, title: `on ${board}`, author: 'a', body: bodyOf(1), attachmentIDs: [] }))._unsafeUnwrap().value;
  for (const n of [2, 3]) (await s.post.create(ALICE, { threadID: thread.id, author: 'a', body: bodyOf(n), attachmentIDs: [] }))._unsafeUnwrap();
  return thread.id;
};

/** One hour of the sweep at `now`, with its own keys. */
const sweep = async (now: number, prefix: string): Promise<number> => {
  const archive = createBodyArchiveRepository(db);
  const bodies = (await archive.list(archivableSince(now), 10))._unsafeUnwrap();
  let keys = 0;
  const newID = () => {
    keys = keys + 1;
    return `${prefix}${keys}`;
  };
  for (const body of bodies) expect(await archiveBody({ bodies: createBodyStore(env.BODIES, db), archive, newID }, body, now)).toEqual(ok(undefined));
  return bodies.length;
};
const rows = async () => (await env.DB.prepare('SELECT no, body_inline, body_r2_key, body_r2_bytes FROM posts WHERE thread_id = ? ORDER BY no').bind(threadID).all()).results;
const hits = async (query: string) => (await services().search.search({ query, board: MEMORY, sort: 'old' }))._unsafeUnwrap().hits.map(({ no }) => no);

const later = () => Date.now() + WAIT + 1000;

beforeEach(async () => {
  db = await resetDB();
  threadID = await seedThreadOf(MEMORY);
});

describe('moving old memory to R2', () => {
  it('moves nothing before 90 days, and nothing twice', async () => {
    expect(await sweep(Date.now(), 'early')).toBe(0);
    expect(await sweep(later(), 'a')).toBe(3);
    const moved = await rows();
    expect(await sweep(later(), 'b')).toBe(0);
    expect(await rows()).toEqual(moved);
    expect(moved).toEqual([1, 2, 3].map((no) => ({ no, body_inline: null, body_r2_key: `bodies/a${no}`, body_r2_bytes: null })));
  });

  it('leaves the other boards', async () => {
    const other = await seedThreadOf('news' as BoardSlug);

    await sweep(later(), 'a');

    expect((await env.DB.prepare('SELECT count(*) AS n FROM posts WHERE thread_id = ? AND body_inline IS NOT NULL').bind(other).first())?.['n']).toBe(3);
  });

  it('keeps the numbers, the replies and the whole text readable', async () => {
    const read = async () => (await services().thread.read({ threadID, window: { kind: 'tail' } }))._unsafeUnwrap().posts;
    const first = 1 as PostNo;
    const replies = async () => (await services().post.replies({ threadID, no: first }))._unsafeUnwrap();
    const updates = async () => (await services().thread.updates({ sinceTime: 0, board: MEMORY }))._unsafeUnwrap();
    const before = await read();
    const [repliesBefore, updatesBefore] = [await replies(), await updates()];

    await sweep(later(), 'a');

    expect(await read()).toEqual(before);
    expect([await replies(), await updates()]).toEqual([repliesBefore, updatesBefore]);
    expect(repliesBefore.replies.length).toBeGreaterThan(0);
    expect(before.map(({ no }) => no)).toEqual([1, 2, 3]);
    expect((await services().post.readChunk({ threadID, no: before[2]?.no ?? before[0]!.no, offset: 0, length: 1000 }))._unsafeUnwrap().text).toBe(bodyOf(3));
  });

  it('finds a moved post by its first 280 characters only', async () => {
    expect([await hits('remember'), await hits('needle number 2')]).toEqual([[1, 2, 3], [2]]);

    await sweep(later(), 'a');

    expect([await hits('remember'), await hits('needle number 2')]).toEqual([[1, 2, 3], []]);
    expect(await hits('ああ')).toEqual([1, 2, 3]);
  });

  it('moves the body on the next run when the switch failed', async () => {
    const archive = createBodyArchiveRepository(db);
    const bodies = createBodyStore(env.BODIES, db);
    const now = later();
    const [first] = (await archive.list(archivableSince(now), 1))._unsafeUnwrap();
    if (first === undefined) throw new Error('no body was listed');
    const outage = new StorageUnavailableError();

    expect(await archiveBody({ bodies, archive: { ...archive, switchBody: () => errAsync(outage) }, newID: () => 'lost' }, first, now)).toEqual(err(outage));
    expect(await sweep(now, 'next')).toBe(3);

    expect((await rows()).map((row) => row['body_r2_key'])).toEqual(['bodies/next1', 'bodies/next2', 'bodies/next3']);
    expect(await bodies.referenced(['bodies/lost'])).toEqual(ok(new Set()));
  });

  it('does not bring back a text that was erased since the list', async () => {
    const archive = createBodyArchiveRepository(db);
    const now = later();
    const [first] = (await archive.list(archivableSince(now), 1))._unsafeUnwrap();
    if (first === undefined) throw new Error('no body was listed');
    await env.DB.prepare('UPDATE posts SET deleted_at = 1 WHERE seq = ?').bind(first.seq).run();
    (await createTextErasureRepository(db).erase({ kind: 'post', seq: first.seq }, 1, now))._unsafeUnwrap();

    expect(await archive.switchBody({ seq: first.seq, text: first.text, key: 'bodies/late' })).toEqual(ok(false));
    expect(await env.DB.prepare('SELECT body_inline, body_r2_key FROM posts WHERE seq = ?').bind(first.seq).first()).toEqual({ body_inline: '', body_r2_key: null });
  });

  it('does not write over a body that was shortened since the list', async () => {
    const archive = createBodyArchiveRepository(db);
    const now = later();
    const [first] = (await archive.list(archivableSince(now), 1))._unsafeUnwrap();
    if (first === undefined) throw new Error('no body was listed');
    const shorter = { seq: first.seq, body: 'short', bodyChars: 5, textChars: 5, searchText: null, excerpt: 'short' };
    await env.DB.batch(bodyRewriteSQL(shorter).map(({ sql, binds }) => prepare(env.DB, sql, binds)));

    expect(await archiveBody({ bodies: createBodyStore(env.BODIES, db), archive, newID: () => 'late' }, first, now)).toEqual(ok(undefined));

    expect(await env.DB.prepare('SELECT body_inline, body_r2_key FROM posts WHERE seq = ?').bind(first.seq).first()).toEqual({ body_inline: 'short', body_r2_key: null });
    expect(await createBodyStore(env.BODIES, db).referenced(['bodies/late'])).toEqual(ok(new Set()));
  });
});
